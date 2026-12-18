# Agenda do estúdio

Agenda compartilhada entre Maísa e Ozelia para o uso do estúdio, das 6h às 23h, todos os dias.

- Entrada por **PIN de 4 números**. O PIN é criado no primeiro acesso, e o celular continua conectado depois disso.
- Grade da semana com uma cor para cada profissional. No celular, a visualização é por dia.
- **O banco não deixa marcar horários sobrepostos.** Um horário que chocar com outro é recusado.
- Observação e valor do serviço são **privados**: só a dona do horário vê. A outra vê apenas "Ocupado – nome".
- Resumo da semana e do mês com o total e o número de atendimentos. Para a Maísa, aparece também o repasse de 10% ao estúdio.
- Atualização em tempo real: quando uma marca um horário, ele aparece para a outra. Como reforço, a página também recarrega a cada 30 s e ao voltar para a aba.

## Arquitetura

- Front-end estático (HTML, CSS e JS puros), sem build.
- Banco no Supabase (projeto `Agenda Estudio`, região São Paulo, plano gratuito).
- As tabelas ficam fechadas por RLS, sem nenhuma policy. Todo acesso passa por funções `SECURITY DEFINER`, que validam o token de sessão gerado pelo PIN.
- PINs são guardados com hash bcrypt (`pgcrypto`). Depois de 5 erros seguidos, a entrada fica bloqueada por 15 minutos.
- As regras ajustáveis ficam na tabela `configuracao`: fuso, horário de abertura e fechamento, tentativas permitidas, minutos de bloqueio e validade da sessão. A taxa do estúdio fica em `profissionais.taxa_estudio`.

## Publicar (GitHub Pages)

1. Crie um repositório e envie o conteúdo desta pasta.
2. No repositório, abra **Settings → Pages**. Em *Source*, escolha **Deploy from a branch** e selecione `main` / `(root)`.
3. Em **Settings → Secrets and variables → Actions**, crie o segredo `SUPABASE_ANON_KEY` com a chave que está em `config.js`. O workflow `manter-ativo.yml` usa essa chave para chamar o banco uma vez por dia e impedir que o plano gratuito pause o projeto.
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
