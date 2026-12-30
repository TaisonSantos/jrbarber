# JRBarber — fila online

Aplicação React com TypeScript, Vite e Tailwind CSS. O login coleta nome e telefone para visualizar a fila. Entrar na fila é uma ação separada: o cliente confirma o e-mail, gera o Pix de R$ 0,10 e só é incluído após a confirmação do pagamento. Agendamentos foram removidos.

## Executar

```bash
npm install
npm run dev
```

O servidor da API cria a tabela `jrbarber_queue_entries` no Neon. Pagamentos usam a API Pix do Mercado Pago no servidor; o token privado nunca é enviado ao navegador. Copie as variáveis de [.env.example](.env.example) para `.env` e preencha `MERCADOPAGO_ACCESS_TOKEN`. Para receber confirmação automática do Mercado Pago em produção, também configure `MERCADOPAGO_WEBHOOK_SECRET` e `APP_BASE_URL` com domínio HTTPS público.

O painel administrativo tem as seções Dashboard, Fila, Histórico, Controle e Visualização. Visualização lista clientes que mantêm a página da fila aberta, com atualização periódica e expiração automática da presença. O Dashboard mostra origem das entradas, distribuição por horário nesta semana e atendimentos concluídos por dia; a Fila permite registrar entradas presenciais e iniciar/finalizar atendimento; o Histórico lista apenas atendimentos finalizados pelo proprietário, com filtros de data, origem e nome e paginação; Controle gerencia a taxa Pix, disponibilidade da entrada remota e catálogo de serviços com preço e duração. As configurações são persistidas no Neon.

O acesso do painel administrativo usa `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `ADMIN_SESSION_SECRET`, guardados somente no `.env`. Use uma senha forte e gere um segredo aleatório com `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.

## Assets

- `public/media/jrbarber-reveal.webp` — animação acelerada exibida na abertura.
- `public/media/jrbarber-queue-loading.webp` — tesoura animada com fundo transparente no loading da fila (34% menor que o GIF enviado).
- `public/media/jrbarber-cards.png` — fundo fotográfico da tela de login.
- `jrbarber-mark.svg` e `jrbarber-mark-mono.svg` — monograma dourado e monocromático.

O projeto consulta a fila no Neon a cada 12 segundos. A confirmação do Pix é consultada pelo servidor e pode também chegar por webhook assinado.
