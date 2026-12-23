/*
 * Escolha do dono do IP privado, igual para todos os ERPs.
 *
 * sessoes: [{ login, inicio: Date, fim: Date|null, ... }]
 * alocacao: quando o A10 entregou o bloco ao IP privado.
 */

function escolher(sessoes, momento, alocacao) {

    var cobre = function(s, quando) {
        return s.inicio <= quando && (!s.fim || s.fim >= quando);
    };

    var anteriores =
        sessoes
            .filter(function(s) { return s.inicio && s.inicio <= momento; })
            .sort(function(a, b) { return b.inicio - a.inicio; });

    /*
     * Só vale a última sessão iniciada antes do momento. Uma mais
     * antiga ainda "aberta" perdeu o registro de fim: o IP já
     * tinha passado para outra conexão.
     */

    var ultima = anteriores[0];
    var achada = ultima && cobre(ultima, momento) ? ultima : null;
    var avisos = [];

    var logins = function(lista) {
        return Array.from(new Set(lista.map(function(s) { return s.login || "sem login"; }))).join(", ");
    };

    var outras =
        anteriores.slice(1).filter(function(s) {
            return cobre(s, momento) && !(achada && s.login === achada.login);
        });

    if (outras.length) {
        avisos.push(
            "Há sessão mais antiga deste IP que também aparece aberta no horário (login " +
            logins(outras) + "). Confira no ERP quem estava conectado."
        );
    }

    if (achada && alocacao && achada.inicio > alocacao) {

        var naAlocacao =
            anteriores.filter(function(s) { return cobre(s, alocacao); });

        if (!naAlocacao.some(function(s) { return s.login === achada.login; })) {
            avisos.push(
                "A sessão do cliente começou depois da alocação do bloco de portas. Na alocação, o IP estava com " +
                (naAlocacao.length ? "o login " + logins(naAlocacao) : "uma conexão não encontrada no ERP") +
                ". Confira antes de responder."
            );
        }
    }

    return { achada: achada, haAnterior: anteriores.length > 0, avisos: avisos };
}


module.exports = { escolher: escolher };
