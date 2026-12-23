/*
 * Integração com o Hubsoft: acha o dono do IP privado
 * (sessão PPPoE aberta no horário) e o contato dele.
 *
 * Interface que outro ERP deve repetir:
 *   consultar(erp, ipPrivado, momento, inicio, alocacao),
 *   onde erp é a linha da tabela erps (ver db.js)
 *     -> { nome, ipPrivado, totalSessoes, avisos, sessao|null }
 */

const { escolher } = require("./sessoes");

// Máximo que a API aceita; ela não tem paginação.
const LIMITE = 50;

/*
 * Token OAuth reaproveitado até expirar. A chave inclui
 * as credenciais: editar o ERP no cadastro força novo login.
 */

const tokens = {};

function chave(h) {
    return [h.id, h.url, h.client_id, h.client_secret, h.usuario, h.senha].join("\n");
}

async function tokenHubsoft(h) {

    var t = tokens[chave(h)];

    if (t && Date.now() < t.expira) {
        return t.token;
    }

    var response =
        await fetch(
            h.url + "/oauth/token",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "application/json"
                },
                body: JSON.stringify({
                    grant_type: "password",
                    client_id: h.client_id,
                    client_secret: h.client_secret,
                    username: h.usuario,
                    password: h.senha
                }),
                signal: AbortSignal.timeout(15000)
            }
        );

    var json =
        await response.json().catch(function() { return {}; });

    if (!response.ok || !json.access_token) {
        throw new Error(
            "Hubsoft login HTTP " + response.status
        );
    }

    tokens[chave(h)] = {
        token: json.access_token,
        expira:
            Date.now() +
            (Number(json.expires_in) || 3600) * 1000 -
            60000
    };

    return json.access_token;
}


/*
 * GET autenticado. Se o token foi recusado antes de expirar,
 * faz login de novo e repete uma vez.
 */

async function get(h, caminho) {

    for (var tentativa = 1; ; tentativa++) {

        var response =
            await fetch(
                h.url + caminho,
                {
                    headers: {
                        "Authorization": "Bearer " + await tokenHubsoft(h),
                        "Accept": "application/json"
                    },
                    signal: AbortSignal.timeout(20000)
                }
            );

        if (response.status === 401) {
            delete tokens[chave(h)];
            if (tentativa === 1) continue;
        }

        var json =
            await response.json().catch(function() { return null; });

        if (!response.ok || !json) {
            throw new Error(
                "Hubsoft HTTP " + response.status + ": " +
                ((json && json.msg) || "resposta inesperada")
            );
        }

        return json;
    }
}


function dataHubsoft(valor) {

    /*
     * Hubsoft manda "2026-12-02 11:59:04-03" ou
     * "2026-12-02 11:59:04" (sem fuso).
     *
     * shortcut: sem fuso assume -03 (Brasil sem horário
     * de verão); revisar se o Hubsoft passar a mandar UTC.
     */

    if (!valor) return null;

    var m =
        String(valor)
            .trim()
            .match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}(?::\d{2})?)?$/);

    if (!m) return null;

    var fuso =
        !m[3] ? "-03:00" :
        m[3].length === 3 ? m[3] + ":00" :
        m[3];

    var d = new Date(m[1] + "T" + m[2] + fuso);

    return isNaN(d.getTime()) ? null : d;
}


function diaBrasilia(d) {
    return new Date(
        d.getTime() - 3 * 3600 * 1000
    ).toISOString().slice(0, 10);
}


async function contatoHubsoft(h, codigoCliente, login) {

    var json =
        await get(
            h,
            "/api/v1/integracao/cliente" +
            "?busca=codigo_cliente" +
            "&termo_busca=" + encodeURIComponent(codigoCliente) +
            // Endereços só vêm se pedidos em "relacoes".
            "&relacoes=endereco_instalacao,endereco_cadastral"
        );

    var c =
        (json.clientes || [])[0] || {};

    // Sem vazios nem repetidos (primário e secundário às vezes são iguais).
    var preenchidos = function(lista) {
        return lista.filter(function(v, i) {
            return v && String(v).trim() && lista.indexOf(v) === i;
        });
    };

    /*
     * Endereço fica no serviço (endereco_instalacao etc.).
     * Só vale o serviço do login da sessão: o cliente pode ter
     * outros, em outros endereços.
     */

    var normal = function(v) { return String(v || "").trim().toLowerCase(); };

    var servico =
        (c.servicos || []).find(function(sv) {
            return normal(sv.login) === normal(login);
        });

    var endereco = function(e) {
        return e && e.completo ? e.completo : null;
    };

    return {
        servicoAchado: Boolean(servico),
        enderecoInstalacao: endereco(servico && servico.endereco_instalacao),
        enderecoCadastral: endereco(servico && servico.endereco_cadastral),
        telefones: preenchidos([
            c.telefone_primario,
            c.telefone_secundario,
            c.telefone_terciario
        ]),
        emails: preenchidos([
            c.email_principal,
            c.email_secundario
        ])
    };
}


/*
 * Sessões do IP iniciadas entre dois dias. Se vier o máximo da
 * API, divide o período ao meio e busca cada parte.
 */

async function buscarSessoes(h, ipPrivado, de, ate) {

    var json =
        await get(
            h,
            "/api/v1/integracao/cliente/extrato_conexao" +
            "?busca=ipv4" +
            "&termo_busca=" + encodeURIComponent(ipPrivado) +
            "&data_inicio=" + de +
            "&data_fim=" + ate +
            "&limit=" + LIMITE
        );

    if (!Array.isArray(json.registros)) {
        throw new Error("Hubsoft: " + (json.msg || "resposta sem a lista de conexões"));
    }

    var registros = json.registros;

    if (registros.length < LIMITE) {
        return { registros: registros, completo: true };
    }

    if (de >= ate) {
        return { registros: registros, completo: false };
    }

    var DIA = 24 * 3600 * 1000;
    var dias = Math.round((Date.parse(ate) - Date.parse(de)) / DIA);
    var meio = Date.parse(de) + Math.floor(dias / 2) * DIA;
    var texto = function(ms) { return new Date(ms).toISOString().slice(0, 10); };

    var a = await buscarSessoes(h, ipPrivado, de, texto(meio));
    var b = await buscarSessoes(h, ipPrivado, texto(meio + DIA), ate);

    // Tira as repetidas entre a busca inteira e as metades.
    var unicas = new Map();

    registros.concat(a.registros, b.registros).forEach(function(r) {
        unicas.set(JSON.stringify([r.username, r.callingstationid, r.acctstarttime]), r);
    });

    return {
        registros: Array.from(unicas.values()),
        completo: a.completo && b.completo
    };
}


async function consultarHubsoft(
    h,
    ipPrivado,
    momento,
    inicio,
    alocacao
) {

    /*
     * O mesmo IP privado roda entre vários clientes,
     * então o dono é quem tinha a sessão PPPoE aberta
     * no horário do ofício.
     *
     * O filtro data_inicio/data_fim do Hubsoft é pela
     * data de INÍCIO da sessão; por isso a janela vai
     * para trás, para pegar sessões longas.
     */

    var busca =
        await buscarSessoes(h, ipPrivado, diaBrasilia(inicio), diaBrasilia(momento));

    var registros = busca.registros;

    var escolha =
        escolher(
            registros.map(function(r) {
                return {
                    r: r,
                    login: r.username || "",
                    inicio: dataHubsoft(r.acctstarttime),
                    fim: dataHubsoft(r.acctstoptime)
                };
            }),
            momento,
            alocacao
        );

    var achada = escolha.achada;
    var avisos = escolha.avisos;

    if (!busca.completo) {
        avisos.push(
            "O Hubsoft devolveu o máximo de " + LIMITE +
            " sessões em um único dia; pode faltar alguma."
        );
    }

    if (!escolha.haAnterior) {
        avisos.push(
            "O Hubsoft só lista sessões iniciadas a partir de " +
            diaBrasilia(inicio).split("-").reverse().join("/") +
            ". Uma conexão mais antiga, ainda aberta no horário, não aparece aqui."
        );
    }

    if (!achada) {
        return {
            nome: h.nome,
            ipPrivado: ipPrivado,
            totalSessoes: registros.length,
            avisos: avisos,
            sessao: null
        };
    }

    var r = achada.r;
    var cliente = r.cliente || {};
    var servico = r.servico || {};

    /*
     * Telefone e e-mail só vêm no cadastro do cliente.
     * Se falhar, o resto do resultado continua valendo.
     */

    var contato = { telefones: [], emails: [] };

    try {
        contato = await contatoHubsoft(h, cliente.codigo_cliente, r.username);

        if (!contato.servicoAchado) {
            avisos.push(
                "O login da sessão não está nos serviços atuais do cliente, então o endereço de instalação ficou em branco."
            );
        }
    }
    catch (e) {
        console.error("ERRO Hubsoft contato:", e.message);
        contato.erro = e.message;
    }

    return {
        nome: h.nome,
        ipPrivado: ipPrivado,
        totalSessoes: registros.length,
        avisos: avisos,
        sessao: {
            login: r.username || "",
            mac: r.callingstationid || "",
            nasPort: r.nasportid || "",
            inicio: achada.inicio.toISOString(),
            fim: achada.fim ? achada.fim.toISOString() : null,
            codigoCliente: cliente.codigo_cliente,
            nome: cliente.nome_razaosocial || "",
            cpfCnpj: cliente.cpf_cnpj || "",
            plano: servico.nome || "",
            statusServico: servico.status || "",
            enderecoInstalacao: contato.enderecoInstalacao || null,
            enderecoCadastral: contato.enderecoCadastral || null,
            telefones: contato.telefones,
            emails: contato.emails,
            contatoErro: contato.erro || null
        }
    };
}


module.exports = {
    consultar: consultarHubsoft
};
