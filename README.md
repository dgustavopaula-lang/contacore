# ContaCore

Escritório contábil digital: carteira de clientes, calendário fiscal automático, honorários, dossiê de documentos, assistente de IA e WhatsApp integrado.

Stack: **Node.js + Express + PostgreSQL + HTML/CSS/JS puro**. Sem build, sem framework de frontend, sem passo de compilação.

---

## O que o sistema faz

| Módulo | O que resolve |
|---|---|
| **Painel** | KPIs da carteira e o *trilho de prazos* — a densidade de entregas dia a dia nos próximos 30 dias |
| **Clientes** | Cadastro com regime tributário, CNAE, honorário, dia de vencimento e flag de folha |
| **Obrigações** | Gera o calendário fiscal do mês inteiro a partir do regime de cada cliente, com um clique |
| **Honorários** | Cobranças recorrentes, baixa de pagamento, inadimplência e recibo em PDF |
| **Documentos** | Upload e arquivamento por cliente/competência, com download autenticado |
| **WhatsApp** | Modelos com variáveis + disparo em lote (lembrete de prazo, cobrança, pedido de documentos) |
| **ContaIA** | Assistente técnico com a chave da API no servidor: dúvida fiscal, classificação contábil, análise de regime, comunicado ao cliente e leitura da carteira |

---

## Instalação

### 1. Banco de dados

Precisa de um PostgreSQL. O mais rápido é o [Neon](https://neon.tech) — plano gratuito, cria em dois minutos e devolve a *connection string*.

### 2. Configurar

```bash
cd contacore
npm install
cp .env.example .env
```

Abra o `.env` e preencha, no mínimo:

```
DATABASE_URL=postgresql://usuario:senha@host.neon.tech/contacore?sslmode=require
JWT_SECRET=<cole aqui um segredo forte>
ADMIN_EMAIL=voce@seuescritorio.com.br
ADMIN_SENHA=<sua senha>
```

Para gerar o `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 3. Subir

```bash
npm start
```

As tabelas são criadas sozinhas na primeira execução, junto com o usuário administrador. Abra `http://localhost:3000`.

### 4. (Opcional) Dados de demonstração

```bash
npm run seed
```

Cria 6 clientes fictícios com 4 competências de obrigações e honorários — útil para ver o painel populado antes de cadastrar a carteira real. **Apaga os clientes existentes**, então não rode em produção.

---

## Ligando a IA

1. Pegue uma chave em https://console.anthropic.com
2. No `.env`: `ANTHROPIC_API_KEY=sk-ant-...`
3. Reinicie o servidor

A chave nunca chega ao navegador. O frontend manda só a pergunta; o servidor monta o contexto (regime, CNAE, situação de folha do cliente selecionado) e chama a API. O prompt do sistema instrui o modelo a citar base legal, sinalizar o que pode ter mudado e nunca inventar alíquota ou prazo.

---

## Ligando o WhatsApp

Três modos, definidos por `WHATSAPP_PROVIDER` no `.env`:

**`link`** (padrão, zero configuração)
Gera links `wa.me` com a mensagem pronta. Você clica em "Abrir" e o WhatsApp já abre com o texto preenchido. Funciona com o número pessoal, não precisa de conta comercial. Para um escritório pequeno, resolve.

**`evolution`** (envio automático)
[Evolution API](https://github.com/EvolutionAPI/evolution-api) self-hosted. Rode em Docker, crie uma instância, leia o QR code, preencha:
```
WHATSAPP_PROVIDER=evolution
EVOLUTION_URL=http://localhost:8080
EVOLUTION_INSTANCE=contacore
EVOLUTION_APIKEY=...
```
As mensagens saem sozinhas. Não é a API oficial da Meta — existe risco de bloqueio se você disparar volume alto.

**`cloud`** (oficial da Meta)
```
WHATSAPP_PROVIDER=cloud
WHATSAPP_TOKEN=...
WHATSAPP_PHONE_ID=...
```
Para iniciar conversa fora da janela de 24 horas, a Meta exige template aprovado. Os modelos livres do sistema só funcionam dentro da janela.

---

## Calendário fiscal

O arquivo `src/services/calendario-fiscal.js` é o coração do sistema. Cada regra descreve uma obrigação recorrente:

```js
{ codigo: 'DAS', titulo: 'DAS - Simples Nacional', esfera: 'Federal',
  regimes: ['Simples Nacional','MEI'], dia: 20, mesOffset: 1, periodicidade: 'mensal' }
```

`mesOffset: 1` significa que vence no mês seguinte à competência. Vencimento que cai em sábado, domingo ou feriado fixo é antecipado para o dia útil anterior.

Vêm configuradas: DAS, PGDAS-D, DEFIS, DASN-SIMEI, DARF PIS/COFINS, EFD-Contribuições, DCTFWeb, IRPJ/CSLL, ECD, ECF, SPED Fiscal, GIA, eSocial, FGTS Digital, DARF INSS e RAIS.

**Revise essa tabela a cada virada de ano.** Prazos mudam por instrução normativa e prorrogação, e obrigações estaduais/municipais variam por UF. Adicionar uma regra nova é acrescentar um objeto no array — nada mais no código precisa mudar.

---

## Deploy no Render

1. Suba para o GitHub
2. No Render: **New › Web Service**, aponte para o repositório
3. Build: `npm install` · Start: `npm start`
4. Adicione as variáveis de ambiente do `.env`
5. O `render.yaml` já está incluído se preferir o modo *blueprint*

Atenção no plano gratuito: o disco é efêmero. Os arquivos enviados em **Documentos** somem no restart. Para uso real, troque `src/routes/documentos.js` por um bucket S3/R2 ou use um disco persistente.

---

## Estrutura

```
contacore/
├── server.js                     Express, rotas, migração no boot
├── src/
│   ├── db.js                     Pool, schema e templates padrão
│   ├── auth.js                   JWT
│   ├── routes/                   8 arquivos, 42 endpoints
│   └── services/
│       ├── calendario-fiscal.js  Regras de vencimento por regime
│       └── whatsapp.js           Três provedores de envio
├── public/
│   ├── index.html                Login + shell da SPA
│   ├── css/style.css
│   └── js/{api.js, app.js}       Fetch/helpers e as 7 telas
├── scripts/seed.js               Carteira de demonstração
└── uploads/                      Documentos anexados
```

---

## Aviso técnico

Este sistema organiza o trabalho do escritório — prazos, cobranças, documentos e comunicação. Ele **não** apura tributo, não transmite declaração e não substitui o software fiscal homologado. As datas e a análise da IA são apoio à decisão; a responsabilidade técnica continua sendo do contador responsável.

---

GPS.dev
