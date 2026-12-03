# Configuração

A API lê `backend/.env` ao arrancar e valida tudo com Zod ([backend/src/config/env.js](../backend/src/config/env.js)). Se faltar algo obrigatório ou houver um valor inválido, fecha de imediato e indica a variável. O modelo está em [backend/.env.example](../backend/.env.example).

> **Linhas vazias:** para as variáveis de texto livre (tokens, SMTP, etc.), `VARIAVEL=` vazio equivale a "não definida". Mas `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PUBLIC_SITE_URL`, `SEED_DEMO_CUSTOMER_EMAIL` e `SEED_DEMO_CUSTOMER_PASSWORD` são validadas (e-mail, URL, comprimento): se não as quiser usar, **apague a linha** em vez de a deixar vazia.

## Canais de notificação: pelo backoffice

E-mail, WhatsApp e a chave do assistente podem ser preenchidos em **Backoffice → Configurações → Canais de notificação** (só ADMIN), sem *deploy* nem reinício. As variáveis de ambiente descritas abaixo continuam a servir como valor por defeito: o que for guardado no backoffice tem prioridade.

- Os valores ficam na base de dados (tabela `Setting`, chave `channels`). Palavras-passe e tokens são cifrados (AES-256-GCM) com uma chave derivada de `JWT_SECRET` e a API nunca os devolve.
- Todas as instâncias que usem a mesma base têm de ter o **mesmo `JWT_SECRET`** para os ler; se o mudar, é preciso escrevê-los de novo.
- Com um servidor SMTP guardado no backoffice, o utilizador e a palavra-passe das variáveis de ambiente não são usados. Mudar de servidor apaga a palavra-passe guardada.
- **Enviar e-mail de teste para mim** confirma o canal de e-mail.

## Obrigatórias

| Variável | Descrição |
|---|---|
| `DATABASE_URL` | Ligação PostgreSQL, ex.: `postgresql://tradex:senha@localhost:5432/tradex?schema=public` |
| `JWT_SECRET` | Segredo de assinatura das sessões, 32+ caracteres. Mudá-lo termina todas as sessões abertas. |

## Servidor

| Variável | Defeito | Descrição |
|---|---|---|
| `NODE_ENV` | `development` | `production` desliga a conta cliente de demonstração do seed e o log do link de recuperação de palavra-passe. |
| `PORT` | `3000` | Porta da API. |
| `CORS_ORIGIN` | `http://localhost:5174` | Origem da loja autorizada a chamar a API (uma só). Também serve de endereço da loja nos links, se `PUBLIC_SITE_URL` não existir. |
| `PUBLIC_SITE_URL` | — | Endereço público da loja, usado nos links de e-mails e mensagens (rastreio, redefinição de palavra-passe). Em produção, defina-o. |
| `JWT_EXPIRES_IN` | `7d` | Validade da sessão (ex.: `12h`, `7d`). |

Localmente também são aceites as origens `http://localhost:5173/5174` e `http://127.0.0.1:5173/5174`.

## Contas

| Variável | Descrição |
|---|---|
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` (mín. 8) | Conta ADMIN criada no arranque se ainda não existir. Sem estas duas, nenhum administrador é criado. |
| `ADMIN_FIRST_NAME`, `ADMIN_LAST_NAME`, `ADMIN_PHONE` | Dados da conta de administrador (defeitos: `Administrador`, `TradeX`). |
| `SEED_DEMO_CUSTOMER_EMAIL`, `SEED_DEMO_CUSTOMER_PASSWORD` (mín. 6) | Cliente de demonstração criado por `npm run db:seed`. Ignorado com `NODE_ENV=production`. |

## Pagamentos

| Variável | Descrição |
|---|---|
| `PAYMENT_WEBHOOK_SECRET` | Segredo do webhook de um gateway de pagamento (`POST /payments/webhook`, cabeçalho `x-webhook-secret`). Vazio = webhook desligado (503). Reservado para uma futura integração (PayGo ou Multicaixa). |

Os métodos de pagamento activos e os dados bancários **não** estão no `.env`: editam-se no backoffice (Configurações) e ficam na base de dados. Por defeito só há transferência bancária.

## WhatsApp (Meta Cloud API)

Sem credenciais nada é enviado: cada aviso fica no histórico como **não enviado**, com o motivo, e pode ser reenviado depois.

| Variável | Defeito | Descrição |
|---|---|---|
| `WHATSAPP_ACCESS_TOKEN` | — | Token de acesso da Cloud API. |
| `WHATSAPP_PHONE_NUMBER_ID` | — | ID do número emissor. Com o token, activa o envio real. |
| `WHATSAPP_VERIFY_TOKEN` | — | Texto à sua escolha, repetido na configuração do webhook na Meta. |
| `WHATSAPP_APP_SECRET` | — | Segredo da aplicação Meta. Serve para validar a assinatura (`X-Hub-Signature-256`) de cada mensagem recebida. Sem ele, o webhook responde 503. |
| `WHATSAPP_GRAPH_VERSION` | `v21.0` | Versão da Graph API. |
| `WHATSAPP_TEMPLATE_ORDER_UPDATE` | — | Nome do modelo aprovado pela Meta para avisos fora da janela de 24 h. Ver [Modelo de aviso](#modelo-de-aviso-fora-da-janela-de-24-h). Sem modelo, os avisos só chegam a quem escreveu nas últimas 24 h. |
| `WHATSAPP_TEMPLATE_LANGUAGE` | `pt_PT` | Idioma do modelo. |

**Configurar o webhook na Meta:** URL de chamada `https://<domínio da API>/api/v1/webhooks/whatsapp`, token de verificação igual ao definido (`WHATSAPP_VERIFY_TOKEN`), e subscrever o campo `messages`. É o webhook que traz os recibos de entrega: sem ele, uma mensagem recusada depois de aceite pela Meta fica marcada como *enviada*.

### O que fazer do lado da Meta

1. Criar a conta **Meta Business** da TradeX e verificar a empresa (Definições do negócio → Centro de segurança).
2. Em [developers.facebook.com](https://developers.facebook.com), criar uma aplicação do tipo *Business* e acrescentar o produto **WhatsApp**.
3. Registar o número emissor. O número não pode estar em uso na aplicação WhatsApp ou WhatsApp Business do telemóvel. Aprovar o nome de apresentação.
4. Criar um **utilizador de sistema** com permissões `whatsapp_business_messaging` e `whatsapp_business_management` e gerar um token permanente (`WHATSAPP_ACCESS_TOKEN`). O token de teste do painel expira em 24 h.
5. Copiar o *Phone number ID* (`WHATSAPP_PHONE_NUMBER_ID`, não é o número de telefone) e o *App Secret* (`WHATSAPP_APP_SECRET`).
6. Adicionar um método de pagamento à conta WhatsApp Business (as mensagens por modelo são pagas).
7. Configurar o webhook (acima) e publicar a aplicação (modo *Live*).
8. Criar o modelo de aviso e esperar a aprovação.

### Modelo de aviso (fora da janela de 24 h)

A Meta só permite texto livre nas 24 h seguintes à última mensagem do cliente. Fora disso, é obrigatório um modelo aprovado, e a maioria dos avisos cai neste caso. Em **WhatsApp Manager → Modelos de mensagem**:

- Categoria **Utilidade** (*Utility*); idioma **Português (POR)**, código `pt_PT`.
- Nome, por exemplo, `aviso_tradex` (o mesmo valor em `WHATSAPP_TEMPLATE_ORDER_UPDATE`).
- Só corpo, com 3 variáveis por esta ordem (o texto não pode começar nem acabar numa variável):

  ```
  Olá {{1}}, temos uma actualização da TradeX sobre {{2}}: {{3}} Obrigado por comprar connosco.
  ```

| Variável | Conteúdo | Exemplo para a aprovação |
|---|---|---|
| `{{1}}` | Primeiro nome | `Maria` |
| `{{2}}` | Número da encomenda, `o seu pedido de produto` ou `a sua conta` | `TDX-AO-2026-0001` |
| `{{3}}` | Resumo do aviso, numa só linha | `Pagamento confirmado. Vamos avançar com a compra na China.` |

A Meta decide a categoria final e pode reclassificar como *Marketing* um modelo demasiado genérico; nesse caso, ajuste o texto e volte a submeter. Fora da janela, o cliente recebe o modelo (o resumo), não o texto completo: os dados bancários e o link seguem no e-mail.

Os clientes têm de ter dado consentimento para receber mensagens (política da Meta): confirme que o checkout e a política de privacidade o dizem.

## E-mail (SMTP)

Sem `SMTP_HOST` nenhum e-mail sai: fica no histórico como não enviado, para reenviar depois.

| Variável | Defeito | Descrição |
|---|---|---|
| `SMTP_HOST` | — | Servidor SMTP. |
| `SMTP_PORT` | `587` | Porta (465 usa TLS directo). |
| `SMTP_USER`, `SMTP_PASS` | — | Credenciais, se o servidor as exigir. |
| `MAIL_FROM` | `TradeX Global <geral@tradeximportacoes.com>` | Remetente. Tem de ser um endereço que o servidor SMTP autorize. |
| `MAIL_REPLY_TO` | — | Endereço que recebe as respostas dos clientes, se não for o remetente. |

Exemplo (Gmail / Google Workspace): `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER` com o endereço e `SMTP_PASS` com uma **palavra-passe de aplicação** (exige verificação em dois passos). Com domínio próprio, configure SPF, DKIM e DMARC no DNS para os e-mails não irem para o spam.

## Ligar o envio real

1. Preencher os campos em **Configurações → Canais de notificação** (ou as variáveis `SMTP_*`, `MAIL_FROM` e `WHATSAPP_*`). Definir também `PUBLIC_SITE_URL` no ambiente da API (na Vercel exige novo *deploy*).
2. No backoffice, em **Notificações**, os canais devem aparecer como *Activo*. No e-mail, a API testa a ligação e as credenciais ao abrir o painel: *Erro* mostra a resposta do servidor SMTP.
3. Enviar uma mensagem manual para uma encomenda de teste com o seu próprio e-mail e telefone.

Não é preciso alterar código nem aplicar migrações. O e-mail e o WhatsApp activam-se de forma independente.

**Ambiente serverless (Vercel):** a API espera pelo envio antes de responder (a função é suspensa depois da resposta), por isso pedidos como criar uma encomenda demoram mais alguns segundos com os canais activos. Um servidor SMTP parado é abandonado ao fim de 10–15 s. Mudar o estado de um lote com muitas encomendas envia-as em grupos de 5; confirme que a duração máxima da função (*Settings → Functions*) chega para o maior lote.

## Assistente de IA (Claude)

| Variável | Defeito | Descrição |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Chave da API Anthropic. Sem ela, o assistente fica desligado: cada conversa recebe uma resposta automática e passa à equipa. |
| `ASSISTANT_MODEL` | `claude-opus-5-5` | Modelo usado. Para modelos que o permitem (`claude-opus-5-5`, `claude-opus-5`, `claude-fable-5-1`, `claude-sonnet-5-5`) activa-se a re-tentativa noutro modelo em caso de recusa. |
| `ASSISTANT_EFFORT` | `low` | Profundidade de raciocínio: `low`, `medium`, `high`, `xhigh` ou `max`. Mais alto = respostas mais lentas e mais caras. |

## Frontend

O Vite lê variáveis de `frontend/.env` (não do `.env` da raiz nem do da API):

| Variável | Defeito | Descrição |
|---|---|---|
| `VITE_API_URL` | `http://localhost:3000/api/v1` | Endereço da API. Em produção, defina-o antes do `npm run build`. |

## Configurações guardadas na base de dados

Editam-se em **Backoffice → Configurações** (apenas administradores) e não exigem reiniciar a API:

| Chave | Conteúdo |
|---|---|
| `shipping` | Prazos mínimo/máximo e % de frete por modalidade (marítimo, aéreo), % de seguro de carga, taxas de entrega (domicílio Luanda, interprovincial). |
| `bank` | Titular e contas bancárias (banco + IBAN) mostradas no checkout. |
| `payments` | Métodos de pagamento activos. |
| `cms` | Conteúdos públicos (destaques, banners, FAQ). Editável também pela equipa (STAFF). |

Se uma chave ainda não existir, a API usa os valores por defeito de [backend/src/config/shipping.js](../backend/src/config/shipping.js) e de [backend/src/infrastructure/settings.js](../backend/src/infrastructure/settings.js).
