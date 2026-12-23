/*
 * Integração com o SGP: acha o dono do IP privado pelo
 * histórico RADIUS e completa com o cadastro do cliente.
 * Mesma interface do hubsoft.js. Autenticação por app +
 * token, gerado em Sistema -> Ferramentas -> Painel Admin
 * -> Tokens.
 */

const { escolher } = require("./sessoes");

const LIMITE = 1000;


function dataSGP(valor) {

    /*
     * SGP manda "2023-01-01T00:00:00", sem fuso.
     *
     * shortcut: assume -03 (horário de Brasília), como no
     * Hubsoft; revisar se o servidor SGP estiver em outro fuso.
     */

    if (!valor) return null;

    var m =
        String(valor)
            .trim()
            .match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/);

    if (!m) return null;

    var d = new Date(m[1] + "T" + m[2] + "-03:00");

    return isNaN(d.getTime()) ? null : d;
}


async function post(s, caminho, campos) {

    var form = new URLSearchParams(
        Object.assign({ app: s.app, token: s.token }, campos)
    );

    var response =
        await fetch(
            s.url + caminho,
            {
                method: "POST",
                headers: { "Accept": "application/json" },
                body: form,
                signal: AbortSignal.timeout(20000)
            }
        );

    var texto = await response.text();
    var json;

    try { json = JSON.parse(texto); }
    catch (e) { json = null; }

    if (!response.ok || json === null) {
        throw new Error(
            "SGP HTTP " + response.status + ": " +
            ((json && json.msg) || texto.slice(0, 200))
        );
    }

    return json;
}


async function contatoSGP(s, login) {

    var json =
        await post(s, "/api/ura/consultacliente/", { login: login });

    var c = (json.contratos || [])[0];

    if (!c) {
        throw new Error(json.msg || "cliente não encontrado pelo login");
    }

    return c;
}


async function consultarSGP(
    s,
    ipPrivado,
    momento,
    inicio,
    alocacao
) {

    /*
     * Cada item de "result" é um serviço com suas sessões
     * em "radacct". O dono é quem tinha a sessão com esse
     * IP aberta no horário do ofício.
     *
     * shortcut: sem filtro de data na API (só pelo IP, até
     * LIMITE serviços). Se o SGP truncar o histórico, usar
     * data_trafego_ini/fim.
     */

    var json =
        await post(s, "/ws/radius/radacct/list/all/", {
            framedipaddress: ipPrivado,
            limit: String(LIMITE)
        });

    if (!Array.isArray(json.result)) {
        throw new Error(json.msg || "resposta inesperada do SGP");
    }

    var sessoes = [];

    json.result.forEach(function(servico) {
        (servico.radacct || []).forEach(function(r) {
            if (r.framedipaddress && r.framedipaddress !== ipPrivado) return;
            sessoes.push({
                servico: servico,
                r: r,
                login: r.username || servico.pppoe_login || "",
                inicio: dataSGP(r.acctstarttime),
                fim: dataSGP(r.acctstoptime)
            });
        });
    });

    var escolha = escolher(sessoes, momento, alocacao);
    var achada = escolha.achada;
    var avisos = escolha.avisos;

    if (json.result.length >= LIMITE) {
        avisos.push(
            "O SGP devolveu o máximo de " + LIMITE + " serviços; pode faltar algum."
        );
    }

    if (!achada) {
        return {
            nome: s.nome,
            ipPrivado: ipPrivado,
            totalSessoes: sessoes.length,
            avisos: avisos,
            sessao: null
        };
    }

    var sv = achada.servico;
    var r = achada.r;
    var login = achada.login;

    /*
     * CPF, telefone e e-mail só vêm no cadastro.
     * Se falhar, o resto do resultado continua valendo.
     */

    var c = {};
    var contatoErro = null;

    try {
        c = await contatoSGP(s, login);
    }
    catch (e) {
        console.error("ERRO SGP contato:", e.message);
        contatoErro = e.message;
    }

    /*
     * Vem como texto ("(99) 9999-9999") ou objeto, conforme
     * a versão do SGP ({ contato, nome, cargo }, como em
     * telefones_cargos). Do objeto, pega o primeiro texto útil.
     */

    var valor = function(v) {
        if (v && typeof v === "object") {
            v = v.contato || v.numero || v.telefone || v.email || v.valor ||
                Object.values(v).find(function(x) { return typeof x === "string" && x.trim(); });
        }
        return v == null ? "" : String(v).trim();
    };

    var semVazios = function(lista) {
        return (Array.isArray(lista) ? lista : [])
            .map(valor)
            .filter(function(v, i, a) {
                return v && a.indexOf(v) === i;
            });
    };

    var enderecoCadastro =
        [
            c.endereco_logradouro,
            c.endereco_numero,
            c.endereco_complemento,
            c.endereco_bairro,
            c.endereco_cidade,
            c.endereco_uf,
            c.endereco_cep
        ].filter(function(v) { return v != null && String(v).trim(); }).join(", ");

    return {
        nome: s.nome,
        ipPrivado: ipPrivado,
        totalSessoes: sessoes.length,
        avisos: avisos,
        sessao: {
            login: login,
            mac: r.callingstationid || "",
            nasPort: r.nasportid || "",
            inicio: achada.inicio.toISOString(),
            fim: achada.fim ? achada.fim.toISOString() : null,
            codigoCliente: c.clienteId != null ? c.clienteId : "",
            nome: c.razaoSocial || sv.nome || "",
            cpfCnpj: c.cpfCnpj || "",
            plano: sv.plano || c.planointernet || "",
            statusServico: String(c.contratoStatusDisplay || "").trim(),
            enderecoInstalacao: sv.endereco || null,
            enderecoCadastral: enderecoCadastro || null,
            telefones: semVazios(c.telefones),
            emails: semVazios(c.emails),
            contatoErro: contatoErro
        }
    };
}


module.exports = {
    consultar: consultarSGP
};
