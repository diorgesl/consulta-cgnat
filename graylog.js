/*
 * Consulta ao Graylog: acha, nos logs do A10, qual IP privado
 * tinha o bloco de portas no horário.
 */

/* ============================================================
   CSV
   ============================================================ */

function parseCSV(texto) {

    var linhas = [];

    var linha = [];
    var campo = "";
    var aspas = false;


    for (var i = 0; i < texto.length; i++) {

        var c = texto[i];


        if (c === '"') {

            if (
                aspas &&
                texto[i + 1] === '"'
            ) {
                campo += '"';
                i++;
            }
            else {
                aspas = !aspas;
            }

        }

        else if (
            c === "," &&
            !aspas
        ) {

            linha.push(campo);
            campo = "";

        }

        else if (
            (c === "\n" || c === "\r") &&
            !aspas
        ) {

            if (
                c === "\r" &&
                texto[i + 1] === "\n"
            ) {
                i++;
            }

            linha.push(campo);
            campo = "";

            if (
                linha.some(function(x) {
                    return x.length > 0;
                })
            ) {
                linhas.push(linha);
            }

            linha = [];

        }

        else {
            campo += c;
        }
    }


    if (campo.length || linha.length) {
        linha.push(campo);
        linhas.push(linha);
    }


    if (linhas.length < 2) {
        return [];
    }


    var cabecalho =
        linhas[0].map(function(x) {
            return x.trim();
        });


    return linhas
        .slice(1)
        .map(function(valores) {

            var obj = {};

            cabecalho.forEach(
                function(nome, index) {

                    obj[nome] =
                        valores[index] || "";

                }
            );

            return obj;

        });
}


/* ============================================================
   EXTRAÇÃO A10
   ============================================================ */

function numero(v) {
    return v == null || String(v).trim() === "" ? NaN : Number(v);
}


/*
 * Formatos do A10 (Traffic Logging Guide):
 *
 *   v2: NAT-TCP-T: 100.92.111.171 -> 203.0.113.10:42496,43007
 *       porta inicial, porta final
 *   v1: NAT-TCP-B: 100.92.111.171 -> 203.0.113.10:42496,512,1
 *       porta inicial, quantidade, passo
 *
 * T e B são alocação; Y e X, liberação do bloco.
 * Sem a mensagem nesse formato, valem os campos do Graylog.
 */

const BLOCO =
    /(\d{1,3}(?:\.\d{1,3}){3})\s*->\s*\d{1,3}(?:\.\d{1,3}){3}:(\d+),\s*(\d+)(?:,\s*(\d+))?/;

function extrairDados(registro) {

    var mensagem = registro.message || "";
    var bloco = mensagem.match(BLOCO);
    var codigo = mensagem.match(/NAT-([A-Z]+)-([A-Z]):/);

    var ipPrivado = bloco ? bloco[1] : registro.source_ip;
    var portaInicio = bloco ? Number(bloco[2]) : numero(registro.port_start);
    var portaFim = bloco ? Number(bloco[3]) : numero(registro.port_end);
    var passo = 1;

    if (bloco && bloco[4]) {
        passo = Number(bloco[4]) || 1;
        portaFim = portaInicio + (Number(bloco[3]) - 1) * passo;
    }

    if (!ipPrivado || !Number.isFinite(portaInicio) || !Number.isFinite(portaFim)) {
        return null;
    }

    return {
        timestamp: registro.timestamp || "",
        ipPrivado: ipPrivado,
        portaInicio: portaInicio,
        portaFim: portaFim,
        passo: passo,
        protocolo: codigo ? codigo[1] : "",
        liberacao: Boolean(codigo && /[XY]/.test(codigo[2])),
        mensagem: mensagem
    };
}


function contem(d, porta) {
    return porta >= d.portaInicio &&
        porta <= d.portaFim &&
        (porta - d.portaInicio) % d.passo === 0;
}


/*
 * Bloco em uso no fim da lista (mais recente primeiro). O A10
 * aloca por protocolo, então cada um é acompanhado à parte.
 */

function blocoAtivo(encontrados) {

    var porProtocolo = {};

    encontrados.slice().reverse().forEach(function(d) {

        var atual = porProtocolo[d.protocolo];

        if (!d.liberacao) {
            porProtocolo[d.protocolo] = d;
        }
        else if (atual && atual.ipPrivado === d.ipPrivado) {
            delete porProtocolo[d.protocolo];
        }
    });

    var ativos =
        encontrados.filter(function(d) {
            return porProtocolo[d.protocolo] === d;
        });

    var ativo = ativos[0] || null;
    var avisos = [];

    ativos.slice(1).forEach(function(d) {
        if (d.ipPrivado !== ativo.ipPrivado) {
            avisos.push(
                "A porta também estava alocada ao IP privado " + d.ipPrivado +
                " em outro protocolo (" + (d.protocolo || "não informado") +
                "). O cliente mostrado é o do protocolo " +
                (ativo.protocolo || "não informado") + "."
            );
        }
    });

    return { ativo: ativo, avisos: avisos };
}


/* ============================================================
   CONSULTA
   ============================================================ */

async function consultar(g, ip, porta, inicio, fim) {

    /*
     * A busca é só pelo IP público; a porta é comparada
     * numericamente aqui.
     */

    var payload = {
        query_string: {
            type: "elasticsearch",
            query_string: "destination_ip:" + ip
        },
        timerange: {
            type: "absolute",
            from: inicio.toISOString(),
            to: fim.toISOString()
        },
        // Sem isto o Graylog só devolve timestamp, source e message.
        fields_in_order: ["timestamp", "source", "message", "source_ip", "port_start", "port_end"]
    };

    var texto;

    try {

        var response =
            await fetch(
                g.url + "/api/views/search/messages",
                {
                    method: "POST",
                    headers: {
                        "Authorization":
                            "Basic " + Buffer.from(g.usuario + ":" + g.senha).toString("base64"),
                        "Content-Type": "application/json",
                        "Accept": "text/csv",
                        "X-Requested-By": "CGNAT-Consulta"
                    },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(120000)
                }
            );

        texto = await response.text();
    }
    catch (e) {
        throw new Error(
            e.name === "TimeoutError"
                ? "O Graylog não respondeu em 2 minutos."
                : "Falha ao acessar o Graylog: " + e.message
        );
    }

    if (!response.ok) {
        throw new Error("Graylog HTTP " + response.status + ": " + texto.slice(0, 500));
    }

    var registros = parseCSV(texto);
    var dados = registros.map(extrairDados).filter(Boolean);

    var encontrados =
        dados
            .filter(function(d) { return contem(d, porta); })
            .sort(function(a, b) {
                return new Date(b.timestamp) - new Date(a.timestamp);
            });

    return Object.assign(
        {
            totalGraylog: registros.length,
            totalLiberacoes: dados.filter(function(d) { return d.liberacao; }).length,
            resultados: encontrados
        },
        blocoAtivo(encontrados)
    );
}


module.exports = {
    consultar: consultar,
    parseCSV: parseCSV,
    extrairDados: extrairDados
};
