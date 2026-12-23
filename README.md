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

Os logs de alocação do A10 em um stream que a busca alcance, com o campo
`destination_ip` (o IP público, é por ele que a consulta busca).

O IP privado e o bloco são lidos da mensagem, nos dois formatos do A10:

```
NAT-TCP-T: 100.92.111.171 -> 203.0.113.10:42496,43007    (porta inicial, porta final)
NAT-TCP-B: 100.92.111.171 -> 203.0.113.10:42496,512,1    (porta inicial, quantidade, passo)
```

Se a mensagem tiver outro formato, valem os campos `source_ip`,
`port_start` e `port_end`.

Mande também os logs de liberação (`NAT-*-Y` e `NAT-*-X`). Com eles, a
página sabe quando um bloco deixou de ser usado. Sem eles, ela considera
a última alocação encontrada e avisa que não pôde confirmar o uso.

Mantenha o A10 e o Graylog com NTP. Alguns minutos de diferença podem
trocar o cliente quando o bloco ou a sessão muda perto do horário pedido.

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

## Avisos no resultado

A página avisa quando a resposta precisa de conferência: sessão antiga
sem fim registrado, sessão iniciada depois da alocação do bloco, blocos
diferentes em TCP e UDP ou falha no cadastro do ERP. Esses avisos
aparecem de novo antes de gerar o PDF.

## PDFs

- **PDF completo:** dados do cliente, login e horários de conexão.
- **PDF só cadastral:** nome, CPF/CNPJ, endereço, telefone e e-mail, sem
  login, horários de conexão nem IP privado.

Os dois mostram o IP, a porta e o horário pedidos no ofício.

## Testes

```sh
node --test
```

Não precisam de Graylog nem de ERP.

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
  quem tiver acesso ao volume `dados` consegue lê-los. Ao mudar a URL de
  um cadastro, a senha precisa ser digitada de novo.
- A página mostra dados pessoais de clientes. Restrinja quem tem o login.

## Arquivos

| Arquivo      | O que faz                                              |
|--------------|--------------------------------------------------------|
| `server.js`  | Servidor HTTP, página e PDF                            |
| `graylog.js` | Consulta ao Graylog e leitura dos logs do A10          |
| `sessoes.js` | Escolha de quem estava com o IP no horário             |
| `db.js`      | Cadastro de Graylogs e ERPs (SQLite) e migrações       |
| `hubsoft.js` | Consulta ao Hubsoft                                     |
| `sgp.js`     | Consulta ao SGP                                         |

Para integrar outro ERP, crie um módulo com
`consultar(erp, ipPrivado, momento, inicio, alocacao)` no mesmo formato de retorno
do `hubsoft.js`, registre o tipo em `db.js` (`TIPOS`) e em `server.js`
(`MODULOS`), e adicione os campos dele no formulário de ERPs.
