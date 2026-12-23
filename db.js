/*
 * Cadastro de ERPs e servidores Graylog (SQLite embutido
 * do Node). Cada Graylog aponta para o ERP que deve ser
 * consultado depois dele.
 *
 * Senhas e tokens ficam em texto puro porque são enviados
 * às APIs; nunca voltam para o navegador.
 */

const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const DB_PATH =
    process.env.DB_PATH ||
    path.join(__dirname, "data", "consulta.db");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);


/*
 * Campos de cada tipo de ERP. "segredos" não voltam para
 * a página; vazio na edição mantém o valor atual.
 */

const TIPOS = {
    hubsoft: {
        nome: "Hubsoft",
        campos: ["client_id", "usuario"],
        segredos: ["client_secret", "senha"]
    },
    sgp: {
        nome: "SGP",
        campos: ["app"],
        segredos: ["token"]
    }
};


/* ============================================================
   ESQUEMA (versionado em PRAGMA user_version)
   ============================================================ */

function versao() {
    return db.prepare("PRAGMA user_version").get().user_version;
}


function migrar(alvo, passo) {

    if (versao() >= alvo) return;

    db.exec("BEGIN");

    try {
        passo();
        db.exec("PRAGMA user_version = " + alvo);
        db.exec("COMMIT");
    }
    catch (e) {
        db.exec("ROLLBACK");
        throw e;
    }
}


migrar(1, function() {

    db.exec(`
        CREATE TABLE IF NOT EXISTS graylogs (
            id      INTEGER PRIMARY KEY AUTOINCREMENT,
            nome    TEXT NOT NULL,
            url     TEXT NOT NULL,
            usuario TEXT NOT NULL,
            senha   TEXT NOT NULL
        )
    `);

    // Importa o Graylog do .env antigo.
    if (
        process.env.GRAYLOG_URL &&
        db.prepare("SELECT COUNT(*) AS n FROM graylogs").get().n === 0
    ) {
        db.prepare(
            "INSERT INTO graylogs (nome, url, usuario, senha) VALUES (?, ?, ?, ?)"
        ).run(
            "Graylog",
            process.env.GRAYLOG_URL.replace(/\/+$/, ""),
            process.env.GRAYLOG_USER || "admin",
            process.env.GRAYLOG_PASSWORD || ""
        );
    }

});


migrar(2, function() {

    db.exec(`
        CREATE TABLE erps (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo          TEXT NOT NULL,
            nome          TEXT NOT NULL,
            url           TEXT NOT NULL,
            client_id     TEXT NOT NULL DEFAULT '',
            client_secret TEXT NOT NULL DEFAULT '',
            usuario       TEXT NOT NULL DEFAULT '',
            senha         TEXT NOT NULL DEFAULT '',
            app           TEXT NOT NULL DEFAULT '',
            token         TEXT NOT NULL DEFAULT ''
        );
        ALTER TABLE graylogs ADD COLUMN erp_id INTEGER;
    `);

    /*
     * Importa os ERPs do .env antigo: HUBSOFT_*, HUBSOFT2_*...
     * e SGP_*, SGP2_*... (só quem tiver _URL).
     */

    var inserir = db.prepare(`
        INSERT INTO erps (tipo, nome, url, client_id, client_secret, usuario, senha, app, token)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    ["HUBSOFT", "SGP"].forEach(function(base) {

        for (var n = 1; n <= 9; n++) {

            var p = (n === 1 ? base : base + n) + "_";
            var env = function(k) { return process.env[p + k] || ""; };

            if (!env("URL")) continue;

            inserir.run(
                base.toLowerCase(),
                env("NOME") || env("URL").replace(/^https?:\/\//, ""),
                env("URL").replace(/\/+$/, ""),
                env("CLIENT_ID"),
                env("CLIENT_SECRET"),
                env("USERNAME"),
                env("PASSWORD"),
                env("APP"),
                env("TOKEN")
            );
        }
    });

    // Com um ERP só, liga todos os Graylogs a ele.
    var unico = db.prepare("SELECT id FROM erps").all();

    if (unico.length === 1) {
        db.prepare("UPDATE graylogs SET erp_id = ?").run(unico[0].id);
    }

});


/* ============================================================
   VALIDAÇÃO
   ============================================================ */

function texto(v) {
    return String(v == null ? "" : v).trim();
}


function url(v) {

    var u = texto(v).replace(/\/+$/, "");

    if (!/^https?:\/\/[^\s/]+/.test(u)) {
        throw new Error("URL inválida (use http:// ou https://).");
    }

    return u;
}


/*
 * Junta o que veio da página com o registro atual:
 * segredo vazio na edição mantém o valor salvo, desde que
 * a URL seja a mesma. Sem isso, trocar a URL mandaria a
 * senha salva para outro servidor.
 */

function mesclar(atual, novo, segredos) {

    var r = Object.assign({}, atual);

    if (novo.url !== atual.url) {
        segredos.forEach(function(k) { r[k] = ""; });
    }

    Object.keys(novo).forEach(function(k) {
        if (segredos.indexOf(k) >= 0 && !novo[k]) return;
        r[k] = novo[k];
    });

    return r;
}


function exigir(r, campos) {
    campos.forEach(function(k) {
        if (!r[k]) {
            throw new Error("Preencha o campo " + k + ".");
        }
    });
}


/* ============================================================
   ERPS
   ============================================================ */

const erps = {

    listar: function() {
        return db.prepare(
            "SELECT id, tipo, nome, url, client_id, usuario, app FROM erps ORDER BY nome"
        ).all();
    },

    obter: function(id) {
        return db.prepare("SELECT * FROM erps WHERE id = ?").get(id);
    },

    salvar: function(e) {

        var tipo = TIPOS[e.tipo];

        if (!tipo) {
            throw new Error("Tipo de ERP inválido.");
        }

        var atual = {};

        if (e.id != null) {
            atual = erps.obter(Number(e.id));
            if (!atual) throw new Error("ERP não encontrado.");
        }

        var novo = { tipo: e.tipo, nome: texto(e.nome), url: url(e.url) };

        tipo.campos.concat(tipo.segredos).forEach(function(k) {
            novo[k] = texto(e[k]);
        });

        var r = mesclar(atual, novo, tipo.segredos);

        exigir(r, ["nome"].concat(tipo.campos, tipo.segredos));

        var colunas = ["tipo", "nome", "url", "client_id", "client_secret", "usuario", "senha", "app", "token"];
        var valores = colunas.map(function(k) { return r[k] || ""; });

        if (e.id == null) {
            return Number(
                db.prepare(
                    "INSERT INTO erps (" + colunas.join(", ") + ") VALUES (" +
                    colunas.map(function() { return "?"; }).join(", ") + ")"
                ).run(...valores).lastInsertRowid
            );
        }

        db.prepare(
            "UPDATE erps SET " +
            colunas.map(function(k) { return k + " = ?"; }).join(", ") +
            " WHERE id = ?"
        ).run(...valores, atual.id);

        return atual.id;
    },

    excluir: function(id) {
        db.prepare("UPDATE graylogs SET erp_id = NULL WHERE erp_id = ?").run(id);
        db.prepare("DELETE FROM erps WHERE id = ?").run(id);
    }
};


/* ============================================================
   GRAYLOGS
   ============================================================ */

const graylogs = {

    listar: function() {
        return db.prepare(
            "SELECT id, nome, url, usuario, erp_id FROM graylogs ORDER BY nome"
        ).all();
    },

    obter: function(id) {
        return db.prepare("SELECT * FROM graylogs WHERE id = ?").get(id);
    },

    salvar: function(g) {

        var atual = {};

        if (g.id != null) {
            atual = graylogs.obter(Number(g.id));
            if (!atual) throw new Error("Graylog não encontrado.");
        }

        var erpId =
            g.erp_id == null || g.erp_id === "" ? null : Number(g.erp_id);

        if (erpId !== null && !erps.obter(erpId)) {
            throw new Error("ERP não encontrado.");
        }

        var r = mesclar(atual, {
            nome: texto(g.nome),
            url: url(g.url),
            usuario: texto(g.usuario),
            senha: String(g.senha || ""),
            erp_id: erpId
        }, ["senha"]);

        exigir(r, ["nome", "usuario", "senha"]);

        if (g.id == null) {
            return Number(
                db.prepare(
                    "INSERT INTO graylogs (nome, url, usuario, senha, erp_id) VALUES (?, ?, ?, ?, ?)"
                ).run(r.nome, r.url, r.usuario, r.senha, r.erp_id).lastInsertRowid
            );
        }

        db.prepare(
            "UPDATE graylogs SET nome = ?, url = ?, usuario = ?, senha = ?, erp_id = ? WHERE id = ?"
        ).run(r.nome, r.url, r.usuario, r.senha, r.erp_id, atual.id);

        return atual.id;
    },

    excluir: function(id) {
        db.prepare("DELETE FROM graylogs WHERE id = ?").run(id);
    }
};


module.exports = {
    DB_PATH: DB_PATH,
    TIPOS: TIPOS,
    erps: erps,
    graylogs: graylogs
};
