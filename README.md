# Agenda do estúdio

Agenda compartilhada entre Maísa e Ozelia para o uso do estúdio, das 6h às 23h, todos os dias.

- Entrada por **PIN de 4 números**. O PIN é criado no primeiro acesso, e o celular continua conectado depois disso.
- Grade da semana com uma cor para cada profissional. No celular, a visualização é por dia.
- **O banco não deixa marcar horários sobrepostos.** Um horário que chocar com outro é recusado.
- Observação e valor do serviço são **privados**: só a dona do horário vê. A outra vê apenas "Ocupado – nome".
- Resumo da semana e do mês com o total e o número de atendimentos. Para a Maísa, aparece também o repasse de 20% ao estúdio.
- Atualização em tempo real: quando uma marca um horário, ele aparece para a outra. Como reforço, a página também recarrega a cada 30 s e ao voltar para a aba.

## Espaços

O mesmo app atende agendas independentes. Cada espaço tem endereço, login, cores e durações próprios, e os dados de um nunca aparecem no outro.

| Espaço | Endereço | Profissionais |
|---|---|---|
| Estúdio | `/agenda_estudio/` | Maísa e Ozelia |
| Espaço Adamas | `/agenda_estudio/adamas/` | Girlene |

- No banco, a tabela `espacos` guarda o nome, o horário de funcionamento e o título das notificações. `profissionais.espaco_id` e `agendamentos.espaco_id` ligam cada registro ao seu espaço.
- A regra que impede choque de horário vale dentro de cada espaço.
- Todas as funções descobrem o espaço pela sessão do PIN.
- Cada pasta tem um `espaco.js` com o slug e as durações rápidas. A pasta `adamas/` também tem `tema.css`, `manifest.webmanifest`, ícones e `sw.js` próprios, para virar um app separado na tela inicial e ter lembretes independentes.
- O login de cada espaço fica guardado numa chave própria do navegador, então dá para usar os dois no mesmo aparelho.

**Novo espaço:** inserir o registro em `espacos` e em `profissionais`, depois copiar a pasta `adamas/` trocando o slug em `espaco.js`, o tema, os textos do `index.html`, o manifest e o ícone.

## Lembretes (notificações)

- Cada uma toca em **Lembretes** e escolhe **1h** ou **2h antes**. No iPhone, isso só funciona com a agenda adicionada à Tela de Início (iOS 16.4 ou mais novo) e aberta pelo ícone.
- A notificação mostra só o horário, sem nome de cliente nem valor.
- Funcionamento: o `pg_cron` chama a Edge Function `enviar-lembretes` a cada 5 minutos. A função envia o Web Push e registra o envio em `lembretes_enviados`, para não repetir. Se o horário for remarcado, o lembrete volta a valer.
- As chaves VAPID foram geradas pela própria função e ficam na tabela `chaves_push`. A privada nunca sai do servidor.
- O código da função está em `supabase/functions/enviar-lembretes/` e já está publicado no projeto.

## Arquitetura

- Front-end estático (HTML, CSS e JS puros), sem build.
- Banco no Supabase (projeto `Agenda Estudio`, região São Paulo, plano gratuito).
- As tabelas ficam fechadas por RLS, sem nenhuma policy. Todo acesso passa por funções `SECURITY DEFINER`, que validam o token de sessão gerado pelo PIN.
- PINs são guardados com hash bcrypt (`pgcrypto`). Depois de 5 erros seguidos, a entrada fica bloqueada por 15 minutos.
- As regras ajustáveis ficam na tabela `configuracao`: fuso, horário de abertura e fechamento, tentativas permitidas, minutos de bloqueio e validade da sessão. A taxa do estúdio fica em `profissionais.taxa_estudio`.

## Publicar (GitHub Pages)

1. Crie um repositório e envie o conteúdo desta pasta.
2. No repositório, abra **Settings → Pages**. Em *Source*, escolha **Deploy from a branch** e selecione `main` / `(root)`.
3. O workflow `manter-ativo.yml` chama o banco uma vez por dia, usando a URL e a chave pública do `config.js`, para o plano gratuito não pausar o projeto. Não é preciso configurar segredo.
4. Envie o link do Pages para as duas. No celular, usem **Compartilhar → Adicionar à Tela de Início** (iPhone) ou **⋮ → Adicionar à tela inicial** (Android).

> Também funciona no Vercel ou no Netlify: é só importar a pasta como site estático.

## Primeiro acesso

Cada uma abre o link, toca no próprio nome e cria o PIN. **Façam isso logo depois de publicar.** Enquanto um PIN não for criado, qualquer pessoa com o link conseguiria criá-lo.

## Esqueceu o PIN?

No Supabase, abra **SQL Editor** e confira o registro:

```sql
SELECT id, nome, pin_hash IS NULL AS sem_pin FROM profissionais WHERE nome = 'Maísa';
```

Depois, limpe o PIN dela para que ela crie outro:

```sql
UPDATE profissionais SET pin_hash = NULL, tentativas_falhas = 0, bloqueado_ate = NULL WHERE nome = 'Maísa';
```
