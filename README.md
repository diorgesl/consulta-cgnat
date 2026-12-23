# Consulta CGNAT

Página web para responder ofícios que pedem "quem usava o IP X, porta Y,
no horário Z". Funciona em redes com CGNAT feito em **A10** que mandam os
logs de alocação de portas para um **Graylog**.

A consulta tem duas etapas:

1. **Graylog:** procura os logs do A10 com aquele IP público e acha o
   bloco de portas que contém a porta pedida. Daí sai o IP privado
   (100.64.x.x) que estava atrás do NAT.
2. **ERP (opcional):** com o IP privado e o horário, pergunta ao
   **Hubsoft** ou ao **SGP** qual cliente tinha a sessão PPPoE aberta com
   aquele IP naquele momento. Volta nome, CPF/CNPJ, endereço de
   instalação, telefones, e-mails, login, MAC e plano.

Dá para consultar vários IPs de uma vez e gerar um PDF para anexar à
resposta do ofício. Se mais de um IP cair no mesmo cliente, ele aparece
uma vez só no PDF, com as ocorrências listadas embaixo.

## O que o Graylog precisa ter

Os logs de alocação do A10 em um stream que a busca alcance, com:

- `destination_ip`: o IP público (é por ele que a consulta busca);
- `source_ip`: o IP privado;
- `port_start` e `port_end`: o bloco de portas.

Se `port_start`/`port_end` não existirem, o bloco é lido da mensagem, no
formato que o A10 grava:

```
100.92.111.171 -> 203.0.113.10:42496,43007
```

A comparação da porta com o bloco é feita na aplicação, não na query do
Graylog. A busca olha `DIAS_PARA_TRAS` dias para trás a partir do horário
pedido (padrão: 30).

O usuário do Graylog precisa de permissão de leitura no stream e acesso
à API de busca (`/api/views/search/messages`).

## Como rodar

Precisa de Docker. A aplicação não tem dependências npm; usa o SQLite
que já vem no Node 22.

```sh
cp .env.example .env    # defina pelo menos APP_PASSWORD
docker compose up -d --build
```

A página fica em `http://servidor:9001`, com login HTTP Basic
(`APP_USER` / `APP_PASSWORD`).

Sem Docker: `node server.js` (Node 22.13 ou mais novo), com as variáveis
do `.env` no ambiente.

## Configuração

O `.env` só guarda o login da página e alguns ajustes, conforme o
`.env.example`. Os Graylogs e os ERPs são cadastrados pela própria
página, nas seções **Servidores Graylog** e **ERPs**, e ficam salvos em
SQLite em `data/consulta.db` (no Docker, no volume `dados`).

Cada Graylog cadastrado aponta para o ERP que deve ser consultado depois
dele, ou para nenhum. Na hora da consulta você escolhe só o Graylog.

### Hubsoft

Campos: URL da API, Client ID, Client secret, usuário e senha de um
usuário de integração. Endpoints usados:

- `POST /oauth/token`
- `GET /api/v1/integracao/cliente/extrato_conexao` (sessões pelo IPv4)
- `GET /api/v1/integracao/cliente` (endereço, telefones e e-mails)

### SGP

Campos: URL do SGP, App e Token. O token é gerado em
**Sistema → Ferramentas → Painel Admin → Tokens** e precisa ter acesso
aos endpoints de RADIUS e de URA:

- `POST /ws/radius/radacct/list/all/` (histórico de sessões pelo IP)
- `POST /api/ura/consultacliente/` (CPF/CNPJ, telefones, e-mails, status)

### Vindo de uma versão antiga

Se o `.env` ainda tiver `GRAYLOG_*`, `HUBSOFT*_` ou `SGP*_`, esses valores
são importados para o cadastro na primeira subida, uma vez só. Com um
único ERP, ele já fica ligado aos Graylogs importados. Depois disso as
variáveis podem sair do `.env`.

## Fuso horário

- O horário do ofício é informado com o fuso escolhido na linha (padrão
  UTC). O resultado e o PDF mostram tudo em UTC.
- Hubsoft e SGP devolvem horários sem fuso em alguns casos. A aplicação
  assume **-03:00 (Brasília)**. Se o seu ERP estiver em outro fuso, os
  horários das sessões vão sair deslocados. Ajuste em `hubsoft.js`
  (`dataHubsoft`) ou `sgp.js` (`dataSGP`).

## Segurança

- Não exponha a página na internet. O login é HTTP Basic; use em rede
  interna ou atrás de VPN/proxy com HTTPS.
- As senhas e tokens do Graylog e dos ERPs ficam em texto puro no SQLite,
  porque são enviados às APIs. Eles nunca voltam para o navegador, mas
  quem tiver acesso ao volume `dados` consegue lê-los.
- A página mostra dados pessoais de clientes. Restrinja quem tem o login.

## Arquivos

| Arquivo      | O que faz                                              |
|--------------|--------------------------------------------------------|
| `server.js`  | Servidor HTTP, página, consulta ao Graylog e PDF       |
| `db.js`      | Cadastro de Graylogs e ERPs (SQLite) e migrações       |
| `hubsoft.js` | Consulta ao Hubsoft                                     |
| `sgp.js`     | Consulta ao SGP                                         |

Para integrar outro ERP, crie um módulo com
`consultar(erp, ipPrivado, momento, inicio)` no mesmo formato de retorno
do `hubsoft.js`, registre o tipo em `db.js` (`TIPOS`) e em `server.js`
(`MODULOS`), e adicione os campos dele no formulário de ERPs.
