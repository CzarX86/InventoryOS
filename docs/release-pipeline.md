# Release Pipeline

## Ambientes Firebase

| Ambiente   | Projeto Firebase    | URL                                    |
|------------|---------------------|----------------------------------------|
| Staging    | `inventoryos-effd5` | https://inventoryos-effd5.web.app      |
| Production | `inventory-os-app`  | https://inventory-os-app.web.app       |

A configuração dos projetos está em [app/.firebaserc](../app/.firebaserc).

## Fluxo de Deploy

1. Abra ou atualize um PR para `main`.
2. Rode a validação local antes do push para reduzir falhas evitáveis no CI e no staging.
3. Aguarde os checks `Test`, `Lint Changed Files` e `Build` passarem.
4. Após o merge, o `Deploy Staging` dispara automaticamente e publica no projeto Firebase de staging.
5. Teste manualmente a URL de staging exibida no resumo do workflow.
6. Quando validado, execute `Deploy Production` manualmente via GitHub Actions e aprove o environment `production` quando solicitado.

### Identificador de versão

Os workflows de staging e produção montam `NEXT_PUBLIC_APP_VERSION` como a versão de `app/package.json` seguida do SHA curto do commit (`<versão>+<sha>`). Assim, publicar o mesmo commit nos dois ambientes gera o mesmo `version.json`, independentemente do contador de execuções de cada workflow.

## Workflows

| Workflow | Trigger | Ambiente |
|---|---|---|
| `CI` | push/PR em `main` e `codex/**` | — |
| `Deploy Staging` | após CI com sucesso em `main` | `staging` |
| `Deploy Production` | manual (`workflow_dispatch`) | `production` |

O CI roda ESLint apenas nos arquivos alterados para não bloquear em dívida técnica de lint legado.

## Validação Local Recomendada

No diretório [app/package.json](../app/package.json) agora existem comandos locais para antecipar o gate do CI:

```bash
cd app
pnpm validate:changed  # lint nos arquivos alterados + testes relacionados
pnpm validate:local    # lint nos arquivos alterados + Jest completo + build
```

O comando `pnpm validate:local` replica o gate essencial do CI antes do push e é executado automaticamente pelo hook versionado `.githooks/pre-push`.

## Gate E2E pré-produção

Antes de aprovar o `Deploy Production`, rode a suíte E2E contra o staging:

```bash
cd app
pnpm run e2e:staging   # @smoke contra https://inventoryos-effd5.web.app
pnpm run e2e:smoke      # @smoke local (sem login)
E2E_AUTH_BYPASS=1 pnpm run e2e:authed  # fluxos logados com admin local (só local)
```

O modo autenticado usa `NEXT_PUBLIC_LOCAL_AUTH_BYPASS=true` no dev server e nunca toca em credenciais reais. O CI executa `@smoke` e `@authed` a cada PR.

### Hook local

O `pnpm install` passa a configurar `core.hooksPath=.githooks` automaticamente quando o repositório está em um clone local comum. Se necessário, a instalação manual do hook pode ser refeita com:

```bash
cd app
pnpm hooks:install
```

Se alguém já usa um `core.hooksPath` customizado, o script não sobrescreve a configuração existente.

## GitHub Environments

Crie dois environments no repositório: `staging` e `production`.

### Variáveis (em cada environment)

| Variável | Descrição |
|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | API key do projeto Firebase |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Auth domain |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | ID do projeto |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Storage bucket |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Sender ID para FCM |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | App ID |
| `NEXT_PUBLIC_FIREBASE_VAPID_KEY` | Chave VAPID para push notifications |

### Secrets (em cada environment)

| Secret | Descrição |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | JSON completo da service account com permissão para deploy de Hosting, Firestore, Storage e Functions |

### Secrets do runtime das Cloud Functions

As Functions de controle de acesso e processamento WhatsApp usam Secret Manager do Firebase/GCP. Configure os valores em cada projeto antes do deploy:

| Secret | Uso |
|---|---|
| `PLATFORM_OWNER_EMAIL` | E-mail Google verificado do proprietário que recebe acesso inicial e fica oculto na plataforma |
| `PLATFORM_ADMIN_EMAIL` | E-mail Google verificado do administrador inicial, que recebe acesso administrativo e permanece visível na gestão de usuários |
| `PLATFORM_WORKSPACE_ID` | Identificador estável do workspace compartilhado por todos os usuários aprovados |
| `GEMINI_API_KEY` | Chave Gemini exclusiva do servidor, sem dependência de referrer do navegador |

O deploy padrão só lê metadados: exige que a versão mais recente de cada segredo esteja `ENABLED`. A conta de deploy precisa de `secretmanager.versions.get` (e das permissões que o Firebase CLI já usa para vincular os secrets). A conta de runtime das Functions continua precisando de `secretmanager.versions.access`. A etapa de verificação não acessa valores nem cria versões. Os workflows não precisam das cópias desses quatro valores no GitHub.

**Provisionamento e rotação (fora do deploy):** um operador autorizado cria o segredo e sua primeira versão pelo Secret Manager se não existirem; para mudar um valor existente, cria explicitamente uma única versão no projeto certo. Não recrie as versões se o valor não mudou. Para Gemini, prepare uma chave do projeto com uso restrito à API Gemini e compatível com chamadas do servidor. Não reutilize como chave final uma credencial distribuída no bundle antigo. Não copie credenciais para o Git ou para logs.

**Aceite em staging (antes de produção):**

1. Verifique metadados das quatro versões e se a chave de servidor está liberada para o modelo. Com um usuário Google aprovado em staging e arquivos sintéticos, faça um novo teste na UI: no Inventário, fotografe uma etiqueta impressa “TESTE | Modelo QA-2048 | P/N QA-2048” e confirme a extração do modelo/P/N; no CRM, grave “Enviar a cotação QA-2048” em um contato de QA. Confira a transcrição e a sugestão de tarefa, sem gravar dados de cliente real.
2. Nos logs de `runAiExtraction` ou em `ai_runs`, confirme as duas execuções com `runId`, modelo `gemini-3.1-flash-lite` e registro de uso; no navegador, confirme que a chamada foi à Function e não ao Gemini. O CI local cobre a chamada e o orçamento com mocks; isso **não** substitui o aceite autenticado com o provedor. O antigo teste que chamava o provedor diretamente com uma chave pública foi removido.
3. Compare os números das últimas versões antes/depois de dois deploys normais sem rotação (ou verifique no Admin Activity a ausência de `SecretManagerService.AddSecretVersion`); o resultado esperado é zero versões novas. Não abra PR ainda se não quiser disparar o deploy automático de staging.
4. Depois de validar staging, repita o procedimento de chave/aceite em produção em janela aprovada. Só revogue a credencial antiga após validar a nova e considerar revisão de rollback. Para reduzir a cobrança já existente, mapeie referências das Functions, revisões do Cloud Run e outros consumidores primeiro. Desabilite versões sem uso em uma janela de teste; desabilitar não elimina a cobrança de armazenamento. Destruição é uma decisão separada, exige aprovação e não deve fazer parte do deploy.

### Workflow manual: Maintain runtime secrets

- Rode **plan** por projeto e segredo. Ele só inspeciona metadados e sinaliza possíveis candidatos; não decide se a versão está sem uso. Verifique Functions Gen 1/Gen 2, todas as revisões Cloud Run mantidas para rollback (inclusive sem tráfego), aliases, integrações e consumidores em outros projetos. Se não for possível comprovar o desuso, mantenha a versão. Não execute junto com deploy/rotação.
- Depois da revisão, use **disable** com IDs numéricos exatos e confirmação no formato `DISABLE <projeto> <segredo> <IDs separados por vírgula>`. Faça o aceite funcional e aguarde sua janela de rollback. Use **destroy** e `DESTROY …` apenas com autorização para os IDs exatos, versões ainda desabilitadas e destruição adiada já configurada no segredo por no mínimo sete dias. O pipeline não habilita essa configuração nem amplia IAM. O comando programa a destruição; confira a data e o desfecho no Secret Manager antes de atribuir economia à limpeza.
- A ação executa apenas de `main`, usa a aprovação do ambiente quando configurada e protege a versão mais recente, duas versões habilitadas e versões com menos de 14 dias. A identidade de manutenção precisa das permissões de metadados e, para aplicação, das permissões pontuais para desativar/destruir os segredos alvo. O deploy normal nunca chama essa ação.

### Billing Export opcional

O reconciliador `reconcileAiBillingExport` roda diariamente e permanece inativo quando a configuração abaixo não existe. Para ativá-lo, habilite o Billing Export detalhado para BigQuery no projeto GCP e conceda à service account de runtime acesso de leitura ao dataset exportado. As variáveis devem apontar para a tabela no formato `project.dataset.table`:

| Variável | Descrição |
|---|---|
| `BILLING_EXPORT_PROJECT_ID` | Projeto GCP que contém a tabela de exportação |
| `BILLING_EXPORT_DATASET` | Dataset do Billing Export |
| `BILLING_EXPORT_TABLE` | Tabela padrão ou detalhada exportada |
| `BILLING_EXPORT_LOCATION` | Localização do dataset; padrão `US` |

O painel mantém o custo de tokens medido/estimado separado do custo oficial retornado pelo Billing Export. A reconciliação filtra serviços de IA, agrupa por mês e registra a origem, créditos e linhas consultadas em `system_billing_reconciliation`.

As credenciais `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_WEBHOOK_SECRET` e `DEEPSEEK_API_KEY` são opcionais. Sem elas, a integração Evolution fica desabilitada e as tarefas roteadas para DeepSeek usam Gemini como fallback; o deploy não cria valores fictícios nem publica credenciais vazias.

Não salve esses valores em `.env`, no repositório ou no bundle público do frontend.

## Configuração inicial do GCP (uma vez por projeto Firebase)

Ao configurar um novo projeto Firebase para deploy de Cloud Functions Gen 2, é necessário:

### 1. Habilitar APIs manualmente no GCP Console

Em um projeto novo, o deploy de production pode falhar em cadeia se as APIs abaixo ainda não tiverem sido habilitadas. O caminho mais seguro é ligar todas antes do primeiro `Deploy Production`:

- [Artifact Registry API](https://console.cloud.google.com/apis/library/artifactregistry.googleapis.com)
- [Cloud Billing API](https://console.developers.google.com/apis/api/cloudbilling.googleapis.com/overview)
- [Cloud Build API](https://console.cloud.google.com/apis/library/cloudbuild.googleapis.com)
- [Cloud Functions API](https://console.cloud.google.com/apis/library/cloudfunctions.googleapis.com)
- [Cloud Run Admin API](https://console.cloud.google.com/apis/library/run.googleapis.com)
- [Eventarc API](https://console.cloud.google.com/apis/library/eventarc.googleapis.com)
- [Firebase Extensions API](https://console.cloud.google.com/apis/library/firebaseextensions.googleapis.com)

### 2. Conceder permissões IAM

Considere as variáveis abaixo:

- `PROJECT_ID`: id do projeto Firebase/GCP
- `PROJECT_NUMBER`: número do projeto GCP
- `DEPLOY_SA`: service account usada no secret `FIREBASE_SERVICE_ACCOUNT`

Execute os comandos abaixo substituindo `PROJECT_ID`, `PROJECT_NUMBER` e `DEPLOY_SA` pelos valores do projeto:

```bash
# Permite que a service account de deploy use APIs do projeto
gcloud projects add-iam-policy-binding PROJECT_ID \
  --member=serviceAccount:DEPLOY_SA \
  --role=roles/serviceusage.serviceUsageConsumer \
  --condition=None

# Permite que a service account de deploy consulte/configure recursos Firebase
gcloud projects add-iam-policy-binding PROJECT_ID \
  --member=serviceAccount:DEPLOY_SA \
  --role=roles/firebase.admin \
  --condition=None

# Necessário para criar/atualizar Cloud Scheduler jobs (funções agendadas)
gcloud projects add-iam-policy-binding PROJECT_ID \
  --member=serviceAccount:DEPLOY_SA \
  --role=roles/cloudscheduler.admin \
  --condition=None
```

Se o deploy também publicar Cloud Functions Gen 2, aplique os bindings adicionais abaixo:

```bash
# Permite que o Pub/Sub crie tokens de autenticação
gcloud projects add-iam-policy-binding PROJECT_ID \
  --member=serviceAccount:service-PROJECT_NUMBER@gcp-sa-pubsub.iam.gserviceaccount.com \
  --role=roles/iam.serviceAccountTokenCreator \
  --condition=None

# Permite que o Compute invocar serviços Cloud Run
gcloud projects add-iam-policy-binding PROJECT_ID \
  --member=serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com \
  --role=roles/run.invoker \
  --condition=None

# Permite que o Compute receber eventos do Eventarc
gcloud projects add-iam-policy-binding PROJECT_ID \
  --member=serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com \
  --role=roles/eventarc.eventReceiver \
  --condition=None

# Permite que a service account de deploy aja como a Compute SA (necessário para Functions Gen 2)
gcloud iam service-accounts add-iam-policy-binding \
  PROJECT_NUMBER-compute@developer.gserviceaccount.com \
  --member=serviceAccount:DEPLOY_SA \
  --role=roles/iam.serviceAccountUser \
  --project=PROJECT_ID

# Permite que a service account de deploy aja como a App Engine default SA
# Necessário quando o Firebase CLI valida/cria recursos associados ao projeto
gcloud iam service-accounts add-iam-policy-binding \
  PROJECT_ID@appspot.gserviceaccount.com \
  --member=serviceAccount:DEPLOY_SA \
  --role=roles/iam.serviceAccountUser \
  --project=PROJECT_ID
```

No projeto production (`inventory-os-app`, número `1097381975276`) também foi necessário conceder `roles/iam.serviceAccountUser` sobre:

- `1097381975276-compute@developer.gserviceaccount.com`
- `inventory-os-app@appspot.gserviceaccount.com`

Para o projeto staging (`inventoryos-effd5`, número `836596473888`) esses passos já tinham sido executados.

### 3. Flag `--force` no deploy

O comando `firebase deploy` inclui `--force` para que o CLI configure automaticamente a cleanup policy do Artifact Registry sem solicitar confirmação interativa. Sem essa flag o deploy falha em ambiente não-interativo (CI) mesmo com as Functions deployadas com sucesso.

## Branch Protection

Configurações recomendadas para `main`:

- 1 review aprovado obrigatório
- Dismiss de reviews obsoletos ao fazer push
- Checks obrigatórios: `Test`, `Lint Changed Files`, `Build`
- Branch deve estar atualizada antes do merge
- Bloquear push direto para `main`

> Se o repositório for privado, branch protection com required checks exige plano pago no GitHub.
