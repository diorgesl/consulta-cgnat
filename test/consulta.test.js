const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const graylog = require("../graylog");
const hubsoft = require("../hubsoft");
const sgp = require("../sgp");
const { escolher } = require("../sessoes");

const fetchReal = globalThis.fetch;
const d = function(s) { return new Date(s); };
const json = function(o, status) { return new Response(JSON.stringify(o), { status: status || 200 }); };

const MOMENTO = d("2026-12-07T12:00:00Z");
const INICIO = d("2026-11-07T12:00:00Z");

async function comFetch(falso, fn) {
    globalThis.fetch = falso;
    try { return await fn(); }
    finally { globalThis.fetch = fetchReal; }
}


/* ---------- Graylog / A10 ---------- */

function consultarLogs(porta, logs) {

    var csv = '"timestamp","message","source_ip","port_start","port_end"\n' +
        logs.map(function(l) {
            return [l[0], l[1], l[2], l[3], l[4]].map(function(v) { return '"' + (v || "") + '"'; }).join(",");
        }).join("\n");

    return comFetch(
        async function() { return new Response(csv); },
        function() { return graylog.consultar({ url: "http://g", usuario: "u", senha: "s" }, "203.0.113.10", porta, INICIO, MOMENTO); }
    );
}

const A = "100.64.0.1 -> 203.0.113.10:42496,43007";
const B = "100.64.0.2 -> 203.0.113.10:42496,43007";

test("A10 v2: início e fim do bloco, com campos do Graylog vazios", async function() {
    var r = await consultarLogs(43007, [["2026-12-01T00:00:00Z", "a10 NAT-OTR-T: " + A]]);
    assert.equal(r.ativo.ipPrivado, "100.64.0.1");
    assert.equal((await consultarLogs(43008, [["2026-12-01T00:00:00Z", "a10 NAT-OTR-T: " + A]])).ativo, null);
});

test("A10 v1: início, quantidade e passo", async function() {
    var logs = [["2026-12-01T00:00:00Z", "a10 NAT-UDP-B: 100.64.0.1 -> 203.0.113.10:36448,8,23"]];
    assert.equal((await consultarLogs(36448 + 7 * 23, logs)).ativo.ipPrivado, "100.64.0.1");
    assert.equal((await consultarLogs(36449, logs)).ativo, null);
    assert.equal((await consultarLogs(36448 + 8 * 23, logs)).ativo, null);
});

test("usa os campos do Graylog quando a mensagem tem outro formato", async function() {
    var r = await consultarLogs(1500, [["2026-12-01T00:00:00Z", "outro formato", "100.64.0.9", "1024", "2047"]]);
    assert.equal(r.ativo.ipPrivado, "100.64.0.9");
});

test("bloco liberado não aponta ninguém", async function() {
    var r = await consultarLogs(42513, [
        ["2026-12-01T00:00:00Z", "a10 NAT-TCP-T: " + A],
        ["2026-12-02T00:00:00Z", "a10 NAT-TCP-Y: " + A]
    ]);
    assert.equal(r.ativo, null);
    assert.equal(r.resultados.length, 2);
    assert.equal(r.totalLiberacoes, 1);
});

test("liberação atrasada do dono anterior não derruba o atual", async function() {
    var r = await consultarLogs(42513, [
        ["2026-12-01T00:00:00Z", "a10 NAT-TCP-T: " + A],
        ["2026-12-02T00:00:00Z", "a10 NAT-TCP-T: " + B],
        ["2026-12-02T00:00:01Z", "a10 NAT-TCP-Y: " + A]
    ]);
    assert.equal(r.ativo.ipPrivado, "100.64.0.2");
});

test("avisa quando TCP e UDP estão com IPs diferentes", async function() {
    var r = await consultarLogs(42513, [
        ["2026-12-01T00:00:00Z", "a10 NAT-TCP-T: " + A],
        ["2026-12-02T00:00:00Z", "a10 NAT-UDP-T: " + B]
    ]);
    assert.equal(r.ativo.ipPrivado, "100.64.0.2");
    assert.match(r.avisos[0], /100\.64\.0\.1.*TCP/);
});


/* ---------- Escolha da sessão ---------- */

const ANA_SEM_FIM = { login: "ana", inicio: d("2026-12-01T00:00:00Z"), fim: null };
const BIA = { login: "bia", inicio: d("2026-12-05T00:00:00Z"), fim: d("2026-12-06T00:00:00Z") };

test("sessão antiga sem fim não vira dona do IP", function() {
    var r = escolher([ANA_SEM_FIM, BIA], MOMENTO);
    assert.equal(r.achada, null);
    assert.match(r.avisos[0], /ana/);
});

test("escolhe a sessão que cobre o horário", function() {
    var r = escolher([ANA_SEM_FIM, BIA], d("2026-12-05T12:00:00Z"));
    assert.equal(r.achada.login, "bia");
    assert.equal(escolher([BIA], d("2026-12-04T00:00:00Z")).achada, null);
});

test("avisa se o cliente entrou depois da alocação do bloco", function() {
    var antes = { login: "ana", inicio: d("2026-12-01T00:00:00Z"), fim: d("2026-12-04T00:00:00Z") };
    var quando = d("2026-12-05T12:00:00Z");
    var alocacao = d("2026-12-03T00:00:00Z");
    assert.match(escolher([antes, BIA], quando, alocacao).avisos[0], /com bia\..*com ana \(sessão encerrada em 04\/12\/2026, 00:00:00 UTC\)/);
    assert.match(escolher([BIA], quando, alocacao).avisos[0], /não mostra quem estava/);
    // O mesmo cliente reconectou: sem aviso.
    assert.deepEqual(escolher([Object.assign({}, antes, { login: "bia" }), BIA], quando, alocacao).avisos, []);
});


/* ---------- Hubsoft ---------- */

function registro(login, inicio, fim) {
    return {
        username: login, acctstarttime: inicio, acctstoptime: fim,
        cliente: { codigo_cliente: 1, nome_razaosocial: login, cpf_cnpj: "1" }, servico: {}
    };
}

function consultarHubsoft(id, responder) {
    return comFetch(
        async function(url) {
            return url.includes("/oauth/token") ? json({ access_token: "t" }) : responder(new URL(url));
        },
        function() { return hubsoft.consultar({ id: id, url: "http://h", nome: "H" }, "100.64.0.1", MOMENTO, INICIO); }
    );
}

test("Hubsoft: não usa o endereço de outro serviço", async function() {
    var r = await consultarHubsoft(1, function(u) {
        return u.pathname.endsWith("extrato_conexao")
            ? json({ registros: [registro("ana", "2026-12-07 08:00:00-03", null)] })
            : json({ clientes: [{ servicos: [{ login: "outro", endereco_instalacao: { completo: "Rua Errada" } }] }] });
    });
    assert.equal(r.sessao.enderecoInstalacao, null);
    assert.match(r.avisos[0], /endereço de instalação/);
});

test("Hubsoft: token recusado faz login de novo uma vez", async function() {
    var n = 0;
    var r = await consultarHubsoft(2, function() {
        return ++n === 1 ? json({}, 401) : json({ registros: [] });
    });
    assert.equal(r.sessao, null);
    assert.match(r.avisos[0], /07\/11\/2026/);

    n = 0;
    await assert.rejects(consultarHubsoft(3, function() { n++; return json({}, 401); }), /401/);
    assert.equal(n, 2);
});

test("Hubsoft: divide o período quando vem o máximo de 50", async function() {

    var todos = [];

    for (var dia = 7; dia <= 30; dia++) {
        for (var h = 10; h < 20; h++) {
            var base = "2026-11-" + String(dia).padStart(2, "0") + " " + h;
            todos.push(registro("x" + dia + h, base + ":00:00-03", base + ":30:00-03"));
        }
    }

    todos.push(registro("dona", "2026-12-07 08:00:00-03", null));

    var r = await consultarHubsoft(4, function(u) {
        if (!u.pathname.endsWith("extrato_conexao")) return json({ clientes: [] });
        var p = u.searchParams;
        return json({
            registros: todos.filter(function(x) {
                var dia = x.acctstarttime.slice(0, 10);
                return dia >= p.get("data_inicio") && dia <= p.get("data_fim");
            }).slice(0, 50)
        });
    });

    assert.equal(r.sessao.login, "dona");
    assert.equal(r.totalSessoes, todos.length);
});


/* ---------- SGP ---------- */

test("SGP: falha no cadastro aparece e não perde a sessão", async function() {
    var r = await comFetch(
        async function(url) {
            return url.includes("radacct")
                ? json({ result: [{ nome: "Ana", radacct: [{ username: "ana", acctstarttime: "2026-12-07T08:00:00" }] }] })
                : json({ msg: "fora do ar" }, 500);
        },
        function() { return sgp.consultar({ url: "http://s", nome: "S" }, "100.64.0.1", MOMENTO, INICIO); }
    );
    assert.equal(r.sessao.login, "ana");
    assert.match(r.sessao.contatoErro, /fora do ar/);
});


/* ---------- Servidor ---------- */

test("servidor: login, cadastro e consulta", async function() {

    var pasta = fs.mkdtempSync(path.join(os.tmpdir(), "consulta-"));

    var falso = http.createServer(function(req, res) {
        res.end('timestamp,message\n2026-12-01T00:00:00Z,"NAT-TCP-T: ' + A + '"\n');
    }).listen(0);
    await once(falso, "listening");

    var livre = http.createServer().listen(0);
    await once(livre, "listening");
    var porta = livre.address().port;
    livre.close();
    await once(livre, "close");

    var app = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
        env: { PATH: process.env.PATH, APP_PASSWORD: "p", WEB_PORT: String(porta), DB_PATH: path.join(pasta, "t.db") }
    });

    after(function() {
        app.kill();
        falso.close();
        fs.rmSync(pasta, { recursive: true, force: true });
    });

    await once(app.stdout, "data");

    var raiz = "http://127.0.0.1:" + porta;

    for (var i = 0; i < 50; i++) {
        if (await fetch(raiz + "/health").catch(function() { return null; })) break;
        await new Promise(function(r) { setTimeout(r, 100); });
    }

    var post = async function(rota, corpo, tipo) {
        var r = await fetch(raiz + rota, {
            method: "POST",
            headers: { authorization: "Basic " + btoa("admin:p"), "content-type": tipo || "application/json" },
            body: JSON.stringify(corpo)
        });
        return { status: r.status, corpo: await r.json() };
    };

    assert.equal((await fetch(raiz + "/")).status, 401);

    var g = { nome: "g", url: "http://127.0.0.1:" + falso.address().port, usuario: "u", senha: "s" };

    assert.equal((await post("/graylogs", g, "text/plain")).status, 400);
    assert.equal((await post("/graylogs", g)).status, 200);

    // Sem senha: aceita se a URL é a mesma, recusa se mudou.
    assert.equal((await post("/graylogs", Object.assign({}, g, { id: 1, nome: "novo", senha: "" }))).status, 200);
    assert.equal((await post("/graylogs", Object.assign({}, g, { id: 1, url: "http://outro", senha: "" }))).status, 400);

    var pedido = { ip: "203.0.113.10", porta: 42513, data: "2026-12-07", hora: "12:00", graylog: 1 };

    var r = await post("/consulta", pedido);
    assert.equal(r.status, 200);
    assert.equal(r.corpo.ativo.ipPrivado, "100.64.0.1");

    r = await post("/consulta", Object.assign({}, pedido, { data: "2999-01-01" }));
    assert.match(r.corpo.erro, /futuro/);
});
