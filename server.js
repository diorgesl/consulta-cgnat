const http = require("http");
const crypto = require("crypto");

const db = require("./db");

// Módulo de consulta de cada tipo de ERP (db.TIPOS).
const MODULOS = {
    hubsoft: require("./hubsoft"),
    sgp: require("./sgp")
};

const WEB_PORT = Number(process.env.WEB_PORT) || 8080;
const DIAS_PARA_TRAS = Number(process.env.DIAS_PARA_TRAS) || 30;


/*
 * Login da página (HTTP Basic Auth).
 */

const APP_USER = process.env.APP_USER || "admin";
const APP_PASSWORD = process.env.APP_PASSWORD || "";

if (!APP_PASSWORD) {
    console.error(
        "ERRO: defina APP_PASSWORD para proteger a página."
    );
    process.exit(1);
}

/* ============================================================
   FRONTEND
   ============================================================ */

const HTML = String.raw`
<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Consulta CGNAT</title>

<style>
body {
    font-family: Arial, sans-serif;
    background: #f4f6f8;
    margin: 0;
    padding: 30px;
    color: #263238;
}

.container {
    max-width: 1200px;
    margin: auto;
}

.box {
    background: white;
    padding: 25px;
    margin-bottom: 20px;
    border-radius: 8px;
    box-shadow: 0 2px 8px rgba(0,0,0,.12);
}

h1 {
    margin-top: 0;
}

.form {
    display: grid;
    grid-template-columns: 2fr 1fr 1.5fr 1.2fr 1fr 1.5fr 44px;
    gap: 15px;
}

label {
    display: block;
    font-weight: bold;
    margin-bottom: 5px;
}

input, select {
    width: 100%;
    box-sizing: border-box;
    padding: 10px;
    font-size: 16px;
}

button {
    margin-top: 20px;
    padding: 12px 25px;
    border: 0;
    border-radius: 5px;
    background: #1976d2;
    color: white;
    font-size: 16px;
    cursor: pointer;
}

button:disabled {
    background: #999;
}

#pdf {
    margin-left: 10px;
    background: #2e7d32;
}

#pdf:disabled {
    background: #999;
}

.form + .form {
    margin-top: 10px;
}

.form + .form label {
    display: none;
}

.linha button {
    margin-top: 0;
    width: 100%;
    padding: 10px 0;
    font-size: 20px;
    line-height: 1;
}

.info {
    background: #e3f2fd;
    border-left: 5px solid #1976d2;
    padding: 15px;
    margin-bottom: 20px;
}

.ok {
    background: #e8f5e9;
    border-left: 5px solid #2e7d32;
    padding: 15px;
    margin-bottom: 20px;
}

.erro {
    background: #ffebee;
    border-left: 5px solid #c62828;
    padding: 15px;
    color: #8e0000;
}

.aviso {
    background: #fff8e1;
    border-left: 5px solid #f9a825;
    padding: 15px;
    margin-bottom: 20px;
}

table {
    width: 100%;
    border-collapse: collapse;
}

th {
    background: #263238;
    color: white;
    text-align: left;
    padding: 10px;
}

td {
    padding: 10px;
    border-bottom: 1px solid #ddd;
    vertical-align: top;
}

.primeiro {
    background: #e8f5e9;
}

.ip {
    color: #1565c0;
    font-weight: bold;
    white-space: nowrap;
}

.portas {
    font-family: monospace;
    white-space: nowrap;
}

.log {
    font-family: monospace;
    font-size: 12px;
}

.cadastro summary {
    font-weight: bold;
    font-size: 18px;
    cursor: pointer;
}

.cadastro .acoes button {
    margin: 0 5px 0 0;
    padding: 6px 12px;
    font-size: 14px;
}

.cad-form {
    display: grid;
    grid-template-columns: 1fr 2fr 1fr 1fr;
    gap: 15px;
    margin-top: 20px;
}

.cancelar {
    background: #777;
    margin-left: 10px;
}

.loading {
    text-align: center;
    font-weight: bold;
}

@media(max-width:800px) {
    .form {
        grid-template-columns: 1fr;
    }

    .form + .form {
        border-top: 1px solid #ddd;
        padding-top: 10px;
    }

    .form + .form label {
        display: block;
    }
}
</style>
</head>

<body>

<div class="container">

<div class="box">

<h1>Consulta CGNAT - A10 / Graylog</h1>

<div id="linhas">

<div class="form linha">

<div>
<label>IP público</label>
<input name="ip" placeholder="203.0.113.10">
</div>

<div>
<label>Porta</label>
<input name="porta"
       type="number"
       min="1"
       max="65535"
       placeholder="42513">
</div>

<div>
<label>Data</label>
<input name="data" type="date">
</div>

<div>
<label>Hora</label>
<input name="hora" type="time" step="1">
</div>

<div>
<label>Fuso da hora</label>
<select name="fuso"></select>
</div>

<div>
<label>Graylog</label>
<select name="graylog"></select>
</div>

<div>
<label>&nbsp;</label>
<button type="button"
        onclick="adicionarLinha()"
        title="Adicionar outra consulta"
        aria-label="Adicionar outra consulta">+</button>
</div>

</div>

</div>

<button id="botao" onclick="consultar()">
Consultar Graylog
</button>

<button id="pdf"
        onclick="gerarPDF()"
        disabled
        title="Faça uma consulta antes de gerar o PDF">
Gerar PDF
</button>

<p>
Janela de pesquisa:
<strong>__DIAS__ dias para trás</strong>
</p>

</div>

<div id="resultado"></div>

<details class="box cadastro" id="cad-graylogs">
<summary>Servidores Graylog</summary>

<table style="margin-top:20px">
<thead>
<tr><th>Nome</th><th>URL</th><th>Usuário</th><th>ERP</th><th></th></tr>
</thead>
<tbody></tbody>
</table>

<form class="cad-form" id="form-graylogs" onsubmit="salvar(event, 'graylogs')">
<input type="hidden" name="id">
<div>
<label>Nome</label>
<input name="nome" required>
</div>
<div>
<label>URL</label>
<input name="url" required placeholder="http://10.0.0.10:9000">
</div>
<div>
<label>Usuário</label>
<input name="usuario" required autocomplete="off">
</div>
<div>
<label>Senha</label>
<input name="senha" class="segredo" type="password" autocomplete="new-password">
</div>
<div>
<label>ERP consultado</label>
<select name="erp_id"></select>
</div>
</form>

<button type="submit" form="form-graylogs" id="salvar-graylogs">Adicionar</button>
<button type="button" class="cancelar" id="cancelar-graylogs" onclick="limpar('graylogs')" hidden>Cancelar edição</button>

</details>

<details class="box cadastro" id="cad-erps">
<summary>ERPs</summary>

<table style="margin-top:20px">
<thead>
<tr><th>Nome</th><th>Tipo</th><th>URL</th><th></th></tr>
</thead>
<tbody></tbody>
</table>

<form class="cad-form" id="form-erps" onsubmit="salvar(event, 'erps')">
<input type="hidden" name="id">
<div>
<label>Tipo</label>
<select name="tipo" onchange="mostrarCamposERP()">
<option value="hubsoft">Hubsoft</option>
<option value="sgp">SGP</option>
</select>
</div>
<div>
<label>Nome</label>
<input name="nome" required>
</div>
<div>
<label>URL</label>
<input name="url" required placeholder="https://empresa.sgp.net.br">
</div>
<div data-tipo="hubsoft">
<label>Client ID</label>
<input name="client_id" required autocomplete="off">
</div>
<div data-tipo="hubsoft">
<label>Client secret</label>
<input name="client_secret" class="segredo" type="password" autocomplete="new-password">
</div>
<div data-tipo="hubsoft">
<label>Usuário</label>
<input name="usuario" required autocomplete="off">
</div>
<div data-tipo="hubsoft">
<label>Senha</label>
<input name="senha" class="segredo" type="password" autocomplete="new-password">
</div>
<div data-tipo="sgp">
<label>App</label>
<input name="app" required autocomplete="off">
</div>
<div data-tipo="sgp">
<label>Token</label>
<input name="token" class="segredo" type="password" autocomplete="new-password">
</div>
</form>

<button type="submit" form="form-erps" id="salvar-erps">Adicionar</button>
<button type="button" class="cancelar" id="cancelar-erps" onclick="limpar('erps')" hidden>Cancelar edição</button>

</details>

</div>

<script>

(function() {
    var sel = document.querySelector('[name="fuso"]');
    for (var h = -12; h <= 14; h++) {
        var o = document.createElement("option");
        o.value = h;
        o.textContent =
            h === 0 ? "UTC / GMT-0" :
            "UTC" + (h > 0 ? "+" : "") + h +
            (h === -3 ? " (Brasília)" : "");
        if (h === 0) o.selected = true;
        sel.appendChild(o);
    }
})();


/*
 * Cadastros de ERPs e Graylogs. A lista de Graylogs
 * também alimenta o select de cada linha de consulta.
 */

var cadastros = { erps: [], graylogs: [] };

var TIPOS_ERP = { hubsoft: "Hubsoft", sgp: "SGP" };


async function api(metodo, url, corpo) {

    var response = await fetch(url, {
        method: metodo,
        headers: { "Content-Type": "application/json" },
        body: corpo ? JSON.stringify(corpo) : undefined
    });

    var json = await response.json().catch(function() { return {}; });

    if (!response.ok) {
        throw new Error(json.erro || "HTTP " + response.status);
    }

    return json;
}


function erpPorId(id) {
    return cadastros.erps.find(function(e) { return e.id === id; });
}


function botoes(tipo, id) {
    return '<td class="acoes">' +
        '<button type="button" onclick="editar(\'' + tipo + '\', ' + id + ')">Editar</button>' +
        '<button type="button" style="background:#c62828" onclick="excluir(\'' + tipo + '\', ' + id + ')">Excluir</button>' +
        '</td>';
}


function opcoes(lista, vazio, rotulo) {
    return (vazio ? '<option value="">' + vazio + '</option>' : '') +
        lista.map(function(x) {
            return '<option value="' + x.id + '">' + escapeHTML(rotulo(x)) + '</option>';
        }).join("");
}


function preencherSelect(sel, html) {
    var atual = sel.value;
    sel.innerHTML = html;
    if (Array.from(sel.options).some(function(o) { return o.value === atual; })) {
        sel.value = atual;
    }
}


async function carregar() {

    cadastros.erps = await api("GET", "/erps");
    cadastros.graylogs = await api("GET", "/graylogs");

    var nomeERP = function(e) { return TIPOS_ERP[e.tipo] + " " + e.nome; };

    document.querySelector("#cad-erps tbody").innerHTML =
        cadastros.erps.length
            ? cadastros.erps.map(function(e) {
                return '<tr>' +
                    '<td>' + escapeHTML(e.nome) + '</td>' +
                    '<td>' + escapeHTML(TIPOS_ERP[e.tipo]) + '</td>' +
                    '<td>' + escapeHTML(e.url) + '</td>' +
                    botoes("erps", e.id) + '</tr>';
            }).join("")
            : '<tr><td colspan="4">Nenhum ERP cadastrado.</td></tr>';

    document.querySelector("#cad-graylogs tbody").innerHTML =
        cadastros.graylogs.length
            ? cadastros.graylogs.map(function(g) {
                var e = erpPorId(g.erp_id);
                return '<tr>' +
                    '<td>' + escapeHTML(g.nome) + '</td>' +
                    '<td>' + escapeHTML(g.url) + '</td>' +
                    '<td>' + escapeHTML(g.usuario) + '</td>' +
                    '<td>' + escapeHTML(e ? nomeERP(e) : "não consulta") + '</td>' +
                    botoes("graylogs", g.id) + '</tr>';
            }).join("")
            : '<tr><td colspan="5">Nenhum Graylog cadastrado.</td></tr>';

    preencherSelect(
        document.querySelector('#form-graylogs [name="erp_id"]'),
        opcoes(cadastros.erps, "Não consultar ERP", nomeERP)
    );

    document.querySelectorAll('#linhas [name="graylog"]').forEach(function(sel) {
        preencherSelect(
            sel,
            cadastros.graylogs.length
                ? opcoes(cadastros.graylogs, null, function(g) { return g.nome; })
                : '<option value="">Nenhum cadastrado</option>'
        );
    });

    if (!cadastros.graylogs.length) {
        document.getElementById("cad-graylogs").open = true;
    }
}


function mostrarCamposERP() {

    var f = document.getElementById("form-erps");

    f.querySelectorAll("[data-tipo]").forEach(function(div) {
        var ativo = div.dataset.tipo === f.tipo.value;
        div.hidden = !ativo;
        div.querySelector("input").disabled = !ativo;
    });
}


function limpar(tipo) {

    var f = document.getElementById("form-" + tipo);

    f.reset();
    f.id.value = "";

    f.querySelectorAll(".segredo").forEach(function(i) {
        i.required = true;
        i.placeholder = "";
    });

    document.getElementById("salvar-" + tipo).textContent = "Adicionar";
    document.getElementById("cancelar-" + tipo).hidden = true;

    if (tipo === "erps") mostrarCamposERP();
}


function editar(tipo, id) {

    var item = cadastros[tipo].find(function(x) { return x.id === id; });
    var f = document.getElementById("form-" + tipo);

    Array.from(f.elements).forEach(function(el) {
        if (!el.name) return;
        el.value = el.classList.contains("segredo") || item[el.name] == null ? "" : item[el.name];
    });

    f.querySelectorAll(".segredo").forEach(function(i) {
        i.required = false;
        i.placeholder = "vazio mantém o atual";
    });

    document.getElementById("salvar-" + tipo).textContent = "Salvar alterações";
    document.getElementById("cancelar-" + tipo).hidden = false;

    if (tipo === "erps") mostrarCamposERP();

    f.nome.focus();
}


async function salvar(e, tipo) {

    e.preventDefault();

    var f = document.getElementById("form-" + tipo);
    var dados = {};

    Array.from(f.elements).forEach(function(el) {
        if (el.name && !el.disabled) dados[el.name] = el.value;
    });

    dados.id = dados.id ? Number(dados.id) : null;

    try {
        await api("POST", "/" + tipo, dados);
        limpar(tipo);
        await carregar();
    }
    catch (err) {
        alert("Não foi possível salvar: " + err.message);
    }
}


async function excluir(tipo, id) {

    var item = cadastros[tipo].find(function(x) { return x.id === id; });

    var aviso =
        tipo === "erps"
            ? 'Excluir o ERP "' + item.nome + '"? Os Graylogs ligados a ele deixam de consultar ERP.'
            : 'Excluir o Graylog "' + item.nome + '"?';

    if (!confirm(aviso)) return;

    try {
        await api("DELETE", "/" + tipo + "/" + id);
        await carregar();
    }
    catch (err) {
        alert("Não foi possível excluir: " + err.message);
    }
}


function escapeHTML(v) {
    return String(v == null ? "" : v)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}


function formatarData(valor) {

    if (!valor) return "";

    var d = new Date(valor);

    if (isNaN(d.getTime())) {
        return valor;
    }

    return d.toLocaleString(
        "pt-BR",
        { timeZone: "UTC" }
    ) + " UTC";
}


function htmlErro(msg) {

    return '<div class="box">' +
        '<div class="erro">' +
        '<strong>Erro</strong><br><br>' +
        escapeHTML(msg) +
        '</div>' +
        '</div>';
}


function mostrarErro(msg) {
    document.getElementById("resultado").innerHTML =
        htmlErro(msg);
}


function campo(linha, nome) {
    return linha.querySelector('[name="' + nome + '"]');
}


function adicionarLinha() {

    var linhas =
        document.getElementById("linhas");

    var ultima =
        linhas.lastElementChild;

    var nova =
        ultima.cloneNode(true);

    // Mantém data, fuso e Graylog; IP, porta e hora vêm vazios.
    ["data", "fuso", "graylog"].forEach(function(n) {
        campo(nova, n).value = campo(ultima, n).value;
    });

    ["ip", "porta", "hora"].forEach(function(n) {
        campo(nova, n).value = "";
    });

    var botao =
        nova.querySelector("button");

    botao.removeAttribute("onclick");
    botao.textContent = "−";
    botao.title = "Remover esta consulta";
    botao.setAttribute("aria-label", "Remover esta consulta");
    botao.onclick = function() {
        nova.remove();
    };

    linhas.appendChild(nova);

    campo(nova, "ip").focus();
}


/*
 * Resultado da última consulta, usado pelo PDF.
 */

var ultimas = [];


function linhaPDF(rotulo, valor) {
    return '<tr><td>' + escapeHTML(rotulo) + '</td><td>' +
        escapeHTML(valor) + '</td></tr>';
}


function horarioInformado(p) {

    var d = p.data.split("-");
    var h = p.hora.length === 5 ? p.hora + ":00" : p.hora;

    return d[2] + "/" + d[1] + "/" + d[0] + " " + h +
        " (UTC" + (p.fuso > 0 ? "+" : "") + (p.fuso || "") + ")";
}


function semCliente(o) {

    var r = o.resposta;

    if (o.erro) {
        return "não localizado (erro na consulta: " + o.erro + ")";
    }

    if (!r.resultados.length) {
        return "não localizado: nenhuma alocação deste IP e porta " +
            "foi encontrada no período";
    }

    if (!r.erp) {
        return "não consultado no ERP, Graylog sem ERP vinculado (IP privado " +
            r.resultados[0].ipPrivado + ")";
    }

    if (r.erp.erro) {
        return "não localizado (erro no " + r.erp.sistema + ": " + r.erp.erro + ")";
    }

    return "não localizado: nenhuma conexão com o IP privado " +
        r.erp.ipPrivado + " no horário informado";
}


function ocorrenciaPDF(o, i) {

    var p = o.pedido;
    var r = o.resposta;
    var s = r && r.erp && r.erp.sessao;

    var t =
        linhaPDF("IP público e porta", p.ip + ":" + p.porta) +
        (r ? linhaPDF("Data/hora", formatarData(r.fim)) : "") +
        (p.fuso !== 0 ? linhaPDF("Informado no ofício", horarioInformado(p)) : "");

    if (s) {
        t +=
            linhaPDF("Nome / Razão social", s.nome) +
            linhaPDF("CPF/CNPJ", s.cpfCnpj) +
            linhaPDF("Endereço de instalação", s.enderecoInstalacao || "não informado") +
            linhaPDF("Telefone", s.telefones.join(" / ") || "não informado") +
            linhaPDF("E-mail", s.emails.join(" / ") || "não informado") +
            linhaPDF("Login de acesso", s.login) +
            linhaPDF("Conexão", conexaoPDF(s));
    }
    else {
        t += linhaPDF("Cliente", semCliente(o));
    }

    return '<div class="ocorrencia">' +
        '<h2>Ocorrência ' + (i + 1) + '</h2>' +
        '<table>' + t + '</table>' +
        '</div>';
}


function conexaoPDF(s) {
    return formatarData(s.inicio) + " até " +
        (s.fim ? formatarData(s.fim) : "em aberto");
}


/*
 * Várias ocorrências do mesmo cliente (mesmo ERP, login e
 * CPF/CNPJ) saem num bloco só: dados do cliente uma vez e
 * a lista de ocorrências embaixo.
 */

function clientePDF(grupo) {

    var s = grupo[0].o.resposta.erp.sessao;

    var numeros = grupo.map(function(g) { return g.i + 1; });

    var titulo =
        "Ocorrências " +
        numeros.slice(0, -1).join(", ") + " e " + numeros[numeros.length - 1];

    var linhas =
        grupo.map(function(g) {
            var p = g.o.pedido;
            var r = g.o.resposta;
            return '<tr>' +
                '<td>' + (g.i + 1) + '</td>' +
                '<td>' + escapeHTML(p.ip + ":" + p.porta) + '</td>' +
                '<td>' + escapeHTML(formatarData(r.fim)) +
                (p.fuso !== 0 ? '<br><small>ofício: ' + escapeHTML(horarioInformado(p)) + '</small>' : '') +
                '</td>' +
                '<td>' + escapeHTML(conexaoPDF(r.erp.sessao)) + '</td>' +
                '</tr>';
        }).join("");

    return '<div class="ocorrencia">' +
        '<h2>' + titulo + '</h2>' +
        '<table>' +
        linhaPDF("Nome / Razão social", s.nome) +
        linhaPDF("CPF/CNPJ", s.cpfCnpj) +
        linhaPDF("Endereço de instalação", s.enderecoInstalacao || "não informado") +
        linhaPDF("Telefone", s.telefones.join(" / ") || "não informado") +
        linhaPDF("E-mail", s.emails.join(" / ") || "não informado") +
        linhaPDF("Login de acesso", s.login) +
        '</table>' +
        '<table class="lista">' +
        '<tr><th>Nº</th><th>IP público e porta</th><th>Data/hora</th><th>Conexão</th></tr>' +
        linhas +
        '</table>' +
        '</div>';
}


function blocosPDF() {

    var grupos = [];
    var porCliente = {};

    ultimas.forEach(function(o, i) {

        var erp = o.resposta && o.resposta.erp;
        var s = erp && erp.sessao;
        var item = { o: o, i: i };

        if (!s) {
            grupos.push([item]);
            return;
        }

        var chave = erp.sistema + "|" + erp.nome + "|" + s.login + "|" + s.cpfCnpj;

        if (porCliente[chave]) {
            porCliente[chave].push(item);
        }
        else {
            porCliente[chave] = [item];
            grupos.push(porCliente[chave]);
        }
    });

    return grupos.map(function(g) {
        return g.length === 1 ? ocorrenciaPDF(g[0].o, g[0].i) : clientePDF(g);
    }).join("");
}


function gerarPDF() {

    if (!ultimas.length) return;

    var oficio = prompt("Número do ofício:");

    if (oficio === null) return;

    oficio = oficio.trim();

    if (!oficio) {
        alert("Informe o número do ofício.");
        return;
    }

    var html =
        '<!DOCTYPE html><html lang="pt-BR"><head>' +
        '<meta charset="UTF-8">' +
        '<title>Ofício ' + escapeHTML(oficio) + '</title>' +
        '<style>' +
        '@page { size: A4; margin: 18mm; }' +
        'body { font-family: Arial, sans-serif; color: #000; font-size: 11pt; line-height: 1.45; margin: 0; }' +
        'h1 { font-size: 15pt; margin: 0 0 6mm; }' +
        '.ocorrencia { border: 1px solid #999; padding: 3mm 4mm; margin-bottom: 5mm; break-inside: avoid; page-break-inside: avoid; }' +
        '.ocorrencia h2 { font-size: 11pt; margin: 0 0 2mm; }' +
        'table { border-collapse: collapse; width: 100%; }' +
        'td { padding: 0.8mm 0; vertical-align: top; }' +
        'td:first-child { width: 48mm; font-weight: bold; padding-right: 3mm; }' +
        '.lista { margin-top: 3mm; font-size: 10pt; }' +
        '.lista th { text-align: left; border-bottom: 1px solid #999; padding: 0.8mm 2mm 0.8mm 0; }' +
        '.lista td { padding: 0.8mm 2mm 0.8mm 0; border-bottom: 1px solid #ddd; }' +
        '.lista td:first-child { width: auto; font-weight: normal; }' +
        '.rodape { margin-top: 8mm; font-size: 9pt; color: #444; }' +
        '</style></head><body>' +
        '<h1>Ofício nº ' + escapeHTML(oficio) + '</h1>' +
        '<p>Seguem os dados dos clientes referentes ao pedido do ofício nº ' +
        escapeHTML(oficio) + '.</p>' +
        '<p>Os horários estão em UTC (GMT-0).</p>' +
        blocosPDF() +
        '<p class="rodape">Documento gerado em ' +
        escapeHTML(formatarData(new Date().toISOString())) +
        '.</p>' +
        '</body></html>';

    var janela = window.open("", "_blank");

    if (!janela) {
        alert("O navegador bloqueou a janela do PDF. Libere os pop-ups desta página.");
        return;
    }

    janela.document.write(html);
    janela.document.close();
    janela.focus();
    janela.print();
}


async function consultar() {

    var botao =
        document.getElementById("botao");

    var resultado =
        document.getElementById("resultado");

    if (botao.disabled) return;

    var linhas =
        Array.from(
            document.querySelectorAll("#linhas .linha")
        );

    var pedidos =
        linhas.map(function(l) {

            return {
                ip: campo(l, "ip").value.trim(),
                porta: Number(campo(l, "porta").value),
                data: campo(l, "data").value,
                hora: campo(l, "hora").value,
                fuso: Number(campo(l, "fuso").value),
                graylog: Number(campo(l, "graylog").value)
            };
        });


    for (var i = 0; i < pedidos.length; i++) {

        var p = pedidos[i];

        var qual =
            pedidos.length > 1
                ? " (consulta " + (i + 1) + ")"
                : "";

        if (!p.graylog) {
            mostrarErro("Cadastre e escolha um Graylog" + qual + ".");
            return;
        }

        if (!p.ip || !p.porta || !p.data || !p.hora) {
            mostrarErro("Preencha todos os campos" + qual + ".");
            return;
        }

        if (p.porta < 1 || p.porta > 65535) {
            mostrarErro("Porta inválida" + qual + ".");
            return;
        }
    }


    botao.disabled = true;
    botao.textContent = "Consultando...";

    var pdf =
        document.getElementById("pdf");

    pdf.disabled = true;

    ultimas =
        pedidos.map(function(p) {
            return { pedido: p };
        });

    resultado.innerHTML =
        pedidos.map(function(p, i) {
            return '<div class="box loading" id="res' + i + '">' +
                'Consultando ' +
                escapeHTML(p.ip + ":" + p.porta) +
                '...</div>';
        }).join("");


    try {

        /*
         * Uma consulta por vez: cada uma varre 30 dias
         * no Graylog.
         */

        for (var j = 0; j < pedidos.length; j++) {

            var html;

            try {

                var response = await fetch(
                    "/consulta",
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify(pedidos[j])
                    }
                );

                var resposta = await response.json();

                if (!response.ok) {
                    throw new Error(
                        resposta.erro || "Erro na consulta"
                    );
                }

                html = htmlResultado(resposta);

                ultimas[j].resposta = resposta;

            }
            catch (e) {

                console.error(e);

                ultimas[j].erro = e.message;

                html = htmlErro(
                    pedidos[j].ip + ":" + pedidos[j].porta +
                    " - " + e.message
                );
            }

            document.getElementById("res" + j).outerHTML = html;
        }

    }
    finally {

        botao.disabled = false;
        botao.textContent = "Consultar Graylog";

        pdf.disabled = false;
        pdf.title = "";

    }
}


function caixaERP(h) {

    if (!h) return "";

    if (h.erro) {
        return '<div class="erro" style="margin-bottom:20px">' +
            '<strong>' + escapeHTML(h.sistema + " " + (h.nome || "")) + ': erro na consulta</strong><br><br>' +
            escapeHTML(h.erro) +
            '</div>';
    }

    if (!h.sessao) {
        return '<div class="aviso">' +
            '<strong>' + escapeHTML(h.sistema + " " + h.nome) + ': nenhuma sessão PPPoE com o IP ' +
            escapeHTML(h.ipPrivado) +
            ' aberta no horário solicitado.</strong><br>' +
            'Sessões desse IP no período: ' + h.totalSessoes +
            '</div>';
    }

    var s = h.sessao;

    return '<div class="ok">' +
        '<strong>Cliente (' + escapeHTML(h.sistema + " " + h.nome) + ')</strong><br><br>' +
        'Nome: <strong>' + escapeHTML(s.nome) + '</strong><br>' +
        'CPF/CNPJ: <strong>' + escapeHTML(s.cpfCnpj) + '</strong><br>' +
        'Código do cliente: <strong>' + escapeHTML(s.codigoCliente) + '</strong><br>' +
        'Login PPPoE: <strong>' + escapeHTML(s.login) + '</strong><br>' +
        'Endereço de instalação: <strong>' + escapeHTML(s.enderecoInstalacao || "não retornado pelo " + h.sistema) + '</strong><br>' +
        (s.enderecoCadastral && s.enderecoCadastral !== s.enderecoInstalacao
            ? 'Endereço cadastral: <strong>' + escapeHTML(s.enderecoCadastral) + '</strong><br>'
            : '') +
        'Telefone: <strong>' + escapeHTML(s.telefones.join(" / ") || "não cadastrado") + '</strong><br>' +
        'E-mail: <strong>' + escapeHTML(s.emails.join(" / ") || "não cadastrado") + '</strong><br>' +
        (s.contatoErro ? '<span style="color:#8e0000">Não foi possível buscar telefone/e-mail: ' + escapeHTML(s.contatoErro) + '</span><br>' : '') +
        'MAC: <strong>' + escapeHTML(s.mac) + '</strong><br>' +
        'Plano: ' + escapeHTML(s.plano) + ' (' + escapeHTML(s.statusServico) + ')<br>' +
        'Sessão: ' + escapeHTML(formatarData(s.inicio)) + ' até ' +
        escapeHTML(s.fim ? formatarData(s.fim) : "em aberto") +
        '</div>';
}


function htmlResultado(r) {

    if (!r.resultados.length) {

        return '<div class="box">' +
            '<div class="erro">' +

            '<strong>Nenhuma alocação encontrada.</strong>' +
            '<br><br>' +

            'IP público: <strong>' +
            escapeHTML(r.ip) +
            '</strong><br>' +

            'Porta: <strong>' +
            r.porta +
            '</strong><br><br>' +

            'O Graylog retornou <strong>' +
            r.totalGraylog +
            '</strong> registros para esse IP, ' +

            'mas nenhum bloco continha numericamente ' +
            'a porta <strong>' +
            r.porta +
            '</strong>.' +

            '</div>' +
            '</div>';
    }


    var primeiro =
        r.resultados[0];

    var linhas = "";


    r.resultados.forEach(function(item, index) {

        linhas +=
            '<tr class="' +
            (index === 0 ? "primeiro" : "") +
            '">' +

            '<td>' +
            escapeHTML(formatarData(item.timestamp)) +
            '</td>' +

            '<td class="ip">' +
            escapeHTML(item.ipPrivado) +
            '</td>' +

            '<td class="portas">' +
            item.portaInicio +
            ' - ' +
            item.portaFim +
            '</td>' +

            '<td class="log">' +
            escapeHTML(item.mensagem) +
            '</td>' +

            '</tr>';
    });


    return '<div class="box">' +

        '<div class="info">' +

        '<strong>Consulta realizada</strong>' +
        '<br><br>' +

        'IP público: <strong>' +
        escapeHTML(r.ip) +
        '</strong><br>' +

        'Porta: <strong>' +
        r.porta +
        '</strong><br>' +

        'Horário solicitado: <strong>' +
        escapeHTML(formatarData(r.fim)) +
        '</strong><br><br>' +

        'Período pesquisado:<br>' +

        escapeHTML(formatarData(r.inicio)) +
        ' até ' +
        escapeHTML(formatarData(r.fim)) +

        '</div>' +


        '<div class="ok">' +

        '<strong>Ocorrência válida mais recente</strong>' +
        '<br><br>' +

        'IP privado: <strong>' +
        escapeHTML(primeiro.ipPrivado) +
        '</strong><br>' +

        'Bloco: <strong>' +
        primeiro.portaInicio +
        ' - ' +
        primeiro.portaFim +
        '</strong><br>' +

        'Registro: <strong>' +
        escapeHTML(formatarData(primeiro.timestamp)) +
        '</strong>' +

        '</div>' +

        caixaERP(r.erp) +

        '<div class="aviso">' +

        'Registros retornados pelo Graylog: <strong>' +
        r.totalGraylog +
        '</strong><br>' +

        'Registros cujo bloco contém a porta ' +
        '<strong>' +
        r.porta +
        '</strong>: <strong>' +
        r.resultados.length +
        '</strong>' +

        '</div>' +


        '<h2>Histórico encontrado</h2>' +

        '<table>' +

        '<thead>' +
        '<tr>' +
        '<th>Timestamp</th>' +
        '<th>IP privado</th>' +
        '<th>Bloco</th>' +
        '<th>Log A10</th>' +
        '</tr>' +
        '</thead>' +

        '<tbody>' +
        linhas +
        '</tbody>' +

        '</table>' +

        '</div>';
}


document.addEventListener(
    "keydown",
    function(e) {

        if (e.key === "Enter" && !e.target.closest(".cadastro")) {
            consultar();
        }

    }
);

limpar("erps");
limpar("graylogs");

carregar().catch(function(e) {
    mostrarErro("Erro ao carregar cadastros: " + e.message);
});

</script>

</body>
</html>
`
    .replace("__DIAS__", String(DIAS_PARA_TRAS));


/* ============================================================
   FUNÇÕES BACKEND
   ============================================================ */

function responder(res, status, tipo, conteudo) {

    res.writeHead(
        status,
        {
            "Content-Type": tipo,
            "Cache-Control": "no-store"
        }
    );

    res.end(conteudo);
}


function iguais(a, b) {

    /*
     * Compara pelo hash para ter tamanho fixo e
     * tempo constante.
     */

    var ha = crypto.createHash("sha256").update(a).digest();
    var hb = crypto.createHash("sha256").update(b).digest();

    return crypto.timingSafeEqual(ha, hb);
}


function autenticado(req) {

    var header =
        req.headers.authorization || "";

    if (!header.startsWith("Basic ")) {
        return false;
    }

    var decodificado =
        Buffer.from(
            header.slice(6),
            "base64"
        ).toString("utf8");

    var separador =
        decodificado.indexOf(":");

    if (separador < 0) {
        return false;
    }

    var usuario =
        decodificado.slice(0, separador);

    var senha =
        decodificado.slice(separador + 1);

    var ok =
        iguais(usuario, APP_USER) &
        iguais(senha, APP_PASSWORD);

    if (!ok) {
        console.log(
            "Login inválido:",
            usuario,
            "de",
            req.socket.remoteAddress
        );
    }

    return ok === 1;
}


function receberJSON(req) {

    return new Promise(function(resolve, reject) {

        var dados = "";

        req.on("data", function(chunk) {

            dados += chunk;

            if (dados.length > 1024 * 1024) {
                reject(
                    new Error("Requisição muito grande.")
                );
                req.destroy();
            }

        });


        req.on("end", function() {

            try {
                resolve(JSON.parse(dados || "{}"));
            }
            catch (e) {
                reject(new Error("JSON inválido."));
            }

        });

    });
}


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

function extrairDados(registro) {

    var mensagem =
        registro.message || "";

    var ipPrivado =
        registro.source_ip || "";

    var portaInicio =
        Number(registro.port_start);

    var portaFim =
        Number(registro.port_end);


    /*
     * Exemplo A10:
     *
     * 100.92.111.171 ->
     * 203.0.113.10:42496,43007
     */

    var regex =
        /(\d{1,3}(?:\.\d{1,3}){3})\s*->\s*(\d{1,3}(?:\.\d{1,3}){3}):(\d+),(\d+)/;


    var match =
        mensagem.match(regex);


    if (match) {

        if (!ipPrivado) {
            ipPrivado = match[1];
        }

        if (!Number.isFinite(portaInicio)) {
            portaInicio = Number(match[3]);
        }

        if (!Number.isFinite(portaFim)) {
            portaFim = Number(match[4]);
        }

    }


    if (
        !Number.isFinite(portaInicio) ||
        !Number.isFinite(portaFim)
    ) {
        return null;
    }


    return {
        timestamp:
            registro.timestamp || "",

        ipPrivado:
            ipPrivado,

        portaInicio:
            portaInicio,

        portaFim:
            portaFim,

        mensagem:
            mensagem
    };
}


/* ============================================================
   GRAYLOG
   ============================================================ */

async function consultarGraylog(
    g,
    ip,
    porta,
    inicio,
    fim
) {

    /*
     * Não fazemos comparação de porta no Graylog.
     *
     * Apenas:
     *
     * destination_ip:203.0.113.10
     *
     * A comparação do range é feita numericamente aqui.
     */

    var payload = {

        query_string: {
            type: "elasticsearch",
            query_string:
                "destination_ip:" + ip
        },

        timerange: {
            type: "absolute",
            from: inicio.toISOString(),
            to: fim.toISOString()
        }
    };


    var auth =
        Buffer.from(
            g.usuario +
            ":" +
            g.senha
        ).toString("base64");


    var response =
        await fetch(
            g.url +
            "/api/views/search/messages",
            {
                method: "POST",

                headers: {
                    "Authorization":
                        "Basic " + auth,

                    "Content-Type":
                        "application/json",

                    "Accept":
                        "text/csv",

                    "X-Requested-By":
                        "CGNAT-Consulta"
                },

                body:
                    JSON.stringify(payload)
            }
        );


    var texto =
        await response.text();


    if (!response.ok) {

        throw new Error(
            "Graylog HTTP " +
            response.status +
            ": " +
            texto
        );
    }


    var registros =
        parseCSV(texto);

    var encontrados = [];


    registros.forEach(function(registro) {

        var dados =
            extrairDados(registro);

        if (!dados) {
            return;
        }


        /*
         * Comparação NUMÉRICA.
         *
         * Exemplo:
         *
         * 42496 <= 42513 <= 43007
         */

        if (
            porta >= dados.portaInicio &&
            porta <= dados.portaFim
        ) {
            encontrados.push(dados);
        }

    });


    encontrados.sort(function(a, b) {

        return (
            new Date(b.timestamp).getTime() -
            new Date(a.timestamp).getTime()
        );

    });


    return {
        totalGraylog:
            registros.length,

        resultados:
            encontrados
    };
}


/* ============================================================
   SERVIDOR HTTP
   ============================================================ */

const servidor =
    http.createServer(
        async function(req, res) {

            /*
             * Login. Só o /health fica aberto,
             * para o healthcheck do Docker.
             */

            if (
                req.url !== "/health" &&
                !autenticado(req)
            ) {

                res.writeHead(
                    401,
                    {
                        "WWW-Authenticate":
                            'Basic realm="Consulta CGNAT", charset="UTF-8"',
                        "Content-Type":
                            "text/plain; charset=utf-8",
                        "Cache-Control":
                            "no-store"
                    }
                );

                res.end("Autenticação necessária.");

                return;
            }


            /*
             * Página
             */

            if (
                req.method === "GET" &&
                req.url === "/"
            ) {

                responder(
                    res,
                    200,
                    "text/html; charset=utf-8",
                    HTML
                );

                return;
            }


            /*
             * favicon
             */

            if (
                req.method === "GET" &&
                req.url === "/favicon.ico"
            ) {

                res.writeHead(204);
                res.end();

                return;
            }


            /*
             * Healthcheck do container
             */

            if (
                req.method === "GET" &&
                req.url === "/health"
            ) {

                responder(
                    res,
                    200,
                    "text/plain; charset=utf-8",
                    "ok"
                );

                return;
            }


            /*
             * Cadastros: /erps e /graylogs
             */

            var rota = req.url.match(/^\/(erps|graylogs)(?:\/(\d+))?$/);

            if (rota) {

                var cadastro = db[rota[1]];

                try {

                    if (req.method === "GET" && !rota[2]) {
                        responder(res, 200, "application/json; charset=utf-8",
                            JSON.stringify(cadastro.listar()));
                        return;
                    }

                    if (req.method === "POST" && !rota[2]) {
                        var id = cadastro.salvar(await receberJSON(req));
                        console.log("Cadastro " + rota[1] + " salvo:", id);
                        responder(res, 200, "application/json; charset=utf-8",
                            JSON.stringify({ id: id }));
                        return;
                    }

                    if (req.method === "DELETE" && rota[2]) {
                        cadastro.excluir(Number(rota[2]));
                        console.log("Cadastro " + rota[1] + " excluído:", rota[2]);
                        responder(res, 200, "application/json; charset=utf-8", "{}");
                        return;
                    }

                    responder(res, 405, "text/plain; charset=utf-8", "405");
                }
                catch (e) {
                    responder(res, 400, "application/json; charset=utf-8",
                        JSON.stringify({ erro: e.message }));
                }

                return;
            }


            /*
             * Consulta
             */

            if (
                req.method === "POST" &&
                req.url === "/consulta"
            ) {

                try {

                    var body =
                        await receberJSON(req);


                    var ip =
                        String(
                            body.ip || ""
                        ).trim();


                    var porta =
                        Number(body.porta);


                    var data =
                        String(
                            body.data || ""
                        );


                    var hora =
                        String(
                            body.hora || ""
                        );


                    var fuso =
                        Number(body.fuso || 0);


                    var graylog =
                        db.graylogs.obter(Number(body.graylog));

                    if (!graylog) {
                        throw new Error(
                            "Escolha um Graylog cadastrado."
                        );
                    }


                    /*
                     * ERP vinculado ao Graylog; sem vínculo,
                     * só o Graylog é consultado.
                     */

                    var erpEscolhido =
                        graylog.erp_id != null
                            ? db.erps.obter(graylog.erp_id)
                            : null;

                    var sistema =
                        erpEscolhido && db.TIPOS[erpEscolhido.tipo].nome;


                    /*
                     * Validações
                     */

                    if (
                        !ip ||
                        !data ||
                        !hora ||
                        !Number.isInteger(porta)
                    ) {
                        throw new Error(
                            "Parâmetros inválidos."
                        );
                    }


                    if (
                        !Number.isInteger(fuso) ||
                        fuso < -12 ||
                        fuso > 14
                    ) {
                        throw new Error(
                            "Fuso inválido."
                        );
                    }


                    if (
                        porta < 1 ||
                        porta > 65535
                    ) {
                        throw new Error(
                            "Porta inválida."
                        );
                    }


                    if (
                        !/^\d{1,3}(\.\d{1,3}){3}$/
                            .test(ip)
                    ) {
                        throw new Error(
                            "IPv4 inválido."
                        );
                    }


                    /*
                     * Hora do ofício no fuso informado
                     * (padrão UTC); vira UTC no Date.
                     */

                    var offset =
                        (fuso < 0 ? "-" : "+") +
                        String(Math.abs(fuso)).padStart(2, "0") +
                        ":00";

                    var horaCompleta =
                        hora.length === 5
                            ? hora + ":00"
                            : hora;


                    var fim =
                        new Date(
                            data +
                            "T" +
                            horaCompleta +
                            offset
                        );


                    if (
                        isNaN(fim.getTime())
                    ) {
                        throw new Error(
                            "Data/hora inválida."
                        );
                    }


                    var inicio =
                        new Date(
                            fim.getTime() -
                            (
                                DIAS_PARA_TRAS *
                                24 *
                                60 *
                                60 *
                                1000
                            )
                        );


                    console.log("");
                    console.log(
                        "Consulta:",
                        ip + ":" + porta
                    );

                    console.log(
                        "Período:",
                        inicio.toISOString(),
                        "->",
                        fim.toISOString()
                    );


                    var resultado =
                        await consultarGraylog(
                            graylog,
                            ip,
                            porta,
                            inicio,
                            fim
                        );


                    console.log(
                        "Graylog " + graylog.nome + ":",
                        resultado.totalGraylog,
                        "registros"
                    );

                    console.log(
                        "Ranges válidos:",
                        resultado.resultados.length
                    );


                    /*
                     * Dono do IP privado no ERP. Se falhar,
                     * o resultado do Graylog sai do mesmo jeito.
                     */

                    var erp = null;

                    if (
                        erpEscolhido &&
                        resultado.resultados.length
                    ) {

                        try {

                            erp =
                                await MODULOS[erpEscolhido.tipo].consultar(
                                    erpEscolhido,
                                    resultado.resultados[0].ipPrivado,
                                    fim,
                                    inicio
                                );

                            console.log(
                                sistema + " " + erpEscolhido.nome + ":",
                                erp.sessao
                                    ? "login " + erp.sessao.login
                                    : "nenhuma sessão no horário"
                            );

                        }
                        catch (e) {

                            console.error(
                                "ERRO " + sistema + ":",
                                e.message
                            );

                            erp = {
                                nome: erpEscolhido.nome,
                                erro: e.message
                            };
                        }
                    }


                    responder(
                        res,
                        200,
                        "application/json; charset=utf-8",
                        JSON.stringify({
                            ip: ip,
                            porta: porta,
                            inicio:
                                inicio.toISOString(),
                            fim:
                                fim.toISOString(),
                            totalGraylog:
                                resultado.totalGraylog,
                            resultados:
                                resultado.resultados,
                            erp:
                                erp &&
                                Object.assign(erp, { sistema: sistema })
                        })
                    );

                }
                catch (e) {

                    console.error(
                        "ERRO:",
                        e.message
                    );


                    responder(
                        res,
                        500,
                        "application/json; charset=utf-8",
                        JSON.stringify({
                            erro: e.message
                        })
                    );

                }

                return;
            }


            responder(
                res,
                404,
                "text/plain; charset=utf-8",
                "404"
            );

        }
    );


/* ============================================================
   START
   ============================================================ */

servidor.listen(
    WEB_PORT,
    "0.0.0.0",
    function() {

        console.log("");
        console.log(
            "========================================"
        );

        console.log(
            " Consulta CGNAT - A10 / Graylog"
        );

        console.log(
            "========================================"
        );

        console.log("");
        console.log(
            "Web:     http://localhost:" +
            WEB_PORT
        );

        console.log(
            "Graylog: " +
            (db.graylogs.listar().map(function(g) { return g.nome; }).join(", ") || "nenhum cadastrado")
        );

        console.log(
            "Banco:   " +
            db.DB_PATH
        );

        console.log(
            "ERP:     " +
            (db.erps.listar().map(function(e) { return db.TIPOS[e.tipo].nome + " " + e.nome; }).join(", ") || "nenhum cadastrado")
        );

        console.log(
            "Janela:  " +
            DIAS_PARA_TRAS +
            " dias"
        );

        console.log("");
        console.log(
            "CTRL+C para encerrar"
        );
        console.log("");

    }
);


/*
 * docker stop manda SIGTERM; sem isso o Node como PID 1
 * ignora o sinal e o container só morre no SIGKILL (10s).
 */

["SIGTERM", "SIGINT"].forEach(function(sinal) {

    process.on(sinal, function() {

        console.log("Encerrando (" + sinal + ")...");

        servidor.close(function() {
            process.exit(0);
        });

        setTimeout(function() {
            process.exit(0);
        }, 5000).unref();

    });

});
