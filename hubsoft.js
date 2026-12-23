/*
 * Integração com o Hubsoft: acha o dono do IP privado
 * (sessão PPPoE aberta no horário) e o contato dele.
 *
 * Interface que outro ERP deve repetir:
 *   consultar(erp, ipPrivado, momento, inicio), onde erp
 *   é a linha da tabela erps (ver db.js)
 *     -> { nome, ipPrivado, totalSessoes, sessao|null }
 */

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

    var response =
        await fetch(
            h.url +
            "/api/v1/integracao/cliente" +
            "?busca=codigo_cliente" +
            "&termo_busca=" + encodeURIComponent(codigoCliente) +
            // Endereços só vêm se pedidos em "relacoes".
            "&relacoes=endereco_instalacao,endereco_cadastral",
            {
                headers: {
                    "Authorization":
                        "Bearer " + await tokenHubsoft(h),
                    "Accept": "application/json"
                },
                signal: AbortSignal.timeout(20000)
            }
        );

    var json =
        await response.json().catch(function() { return {}; });

    if (!response.ok) {
        throw new Error(
            "HTTP " + response.status + ": " + (json.msg || "")
        );
    }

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
     * Pega o serviço do login da sessão; se não achar, o primeiro.
     */

    var servicos = c.servicos || [];

    var servico =
        servicos.find(function(sv) {
            return sv.login === login;
        }) || servicos[0] || {};

    var endereco = function(e) {
        return e && e.completo ? e.completo : null;
    };

    return {
        enderecoInstalacao: endereco(servico.endereco_instalacao),
        enderecoCadastral: endereco(servico.endereco_cadastral),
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


async function consultarHubsoft(
    h,
    ipPrivado,
    momento,
    inicio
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

    var url =
        h.url +
        "/api/v1/integracao/cliente/extrato_conexao" +
        "?busca=ipv4" +
        "&termo_busca=" + encodeURIComponent(ipPrivado) +
        "&data_inicio=" + diaBrasilia(inicio) +
        "&data_fim=" + diaBrasilia(momento) +
        "&limit=50";

    var response =
        await fetch(
            url,
            {
                headers: {
                    "Authorization":
                        "Bearer " + await tokenHubsoft(h),
                    "Accept": "application/json"
                },
                signal: AbortSignal.timeout(20000)
            }
        );

    if (response.status === 401) {
        delete tokens[chave(h)];
    }

    var json =
        await response.json().catch(function() { return {}; });

    if (!response.ok) {
        throw new Error(
            "Hubsoft HTTP " +
            response.status +
            ": " +
            (json.msg || "")
        );
    }

    var registros =
        Array.isArray(json.registros)
            ? json.registros
            : [];

    var sessoes =
        registros
            .map(function(r) {
                return {
                    r: r,
                    inicio: dataHubsoft(r.acctstarttime),
                    fim: dataHubsoft(r.acctstoptime)
                };
            })
            .filter(function(s) {
                return s.inicio;
            })
            .sort(function(a, b) {
                return b.inicio - a.inicio;
            });

    /*
     * A sessão mais recente que começou antes do momento
     * e ainda não tinha terminado.
     */

    var achada =
        sessoes.find(function(s) {
            return (
                s.inicio <= momento &&
                (!s.fim || s.fim >= momento)
            );
        });

    if (!achada) {
        return {
            nome: h.nome,
            ipPrivado: ipPrivado,
            totalSessoes: registros.length,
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
    }
    catch (e) {
        console.error("ERRO Hubsoft contato:", e.message);
        contato.erro = e.message;
    }

    return {
        nome: h.nome,
        ipPrivado: ipPrivado,
        totalSessoes: registros.length,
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
