# Cloud Gallery

A small private photo gallery that runs on **Azure and Google Cloud**. Users sign in with Microsoft, upload photos,
get thumbnails created automatically and share a single photo with a link that expires after 24 hours.

- **Live app:** https://blue-river-0c4b1710f.5.azurestaticapps.net
- **Demo video:** https://www.youtube.com/watch?v=F0fJrBhFiQ8

## Architecture

```mermaid
flowchart LR
  user([Browser])
  entra[Microsoft Entra ID]
  ga[Google Analytics 4]

  subgraph azure [Azure]
    web[Static Web Apps<br>front end]
    api[Container Apps<br>Node.js API]
    blob[(Blob Storage<br>private photos and thumbs)]
    events[Event Grid]
    queue[[Storage Queue]]
    fn[Azure Function<br>thumbnail]
    kv[Key Vault<br>share link key]
  end

  subgraph gcp [Google Cloud]
    wif[Workload Identity Federation]
    fs[(Firestore<br>photo records)]
  end

  user --> web
  user -- sign in --> entra
  user -- custom events --> ga
  user -- access token --> api
  api -- save photo --> blob
  api -- read secret --> kv
  blob -- BlobCreated --> events --> queue --> fn
  fn -- write thumbnail --> blob
  api -- Entra token --> wif
  fn -- Entra token --> wif
  wif -- short-lived access --> fs
```

### What happens on an upload

1. The browser sends the photo to the API with an Entra ID access token. The API checks signature, issuer, audience,
   expiry and scope.
2. The API writes a record with status `processing` to Firestore (Google Cloud) and stores the file in a private
   container (Azure).
3. Blob Storage raises a `BlobCreated` event. Event Grid puts it on a queue, and the queue triggers the function.
4. The function creates a WebP thumbnail and sets the Firestore record to `ready`. The browser then shows it.

A failed event is retried five times and then moved to the poison queue, so no upload is lost silently.

## Which component runs where, and why

| Component | Service | Cloud | Why |
| --- | --- | --- | --- |
| Front end | Static Web Apps (Free) | Azure | Free hosting with HTTPS |
| API | Container Apps | Azure | Scales to zero, runs a normal container, has a managed identity |
| Object storage | Blob Storage | Azure | Next to the API and the function, so no traffic cost between clouds for images |
| Function | Functions, Flex Consumption | Azure | Scales to zero and is triggered by the upload event |
| Database | Firestore | Google Cloud | Free quota without a billing account, document model fits photo records |
| Secrets | Key Vault | Azure | Read by the API with its managed identity |
| Sign-in | Entra ID | Azure | Course requirement; PKCE flow without a client secret |
| Analytics | Google Analytics 4 | Google | Events `login`, `upload_photo`, `share_photo`, `delete_photo` |

### How the two clouds talk without keys

The API and the function have an Azure managed identity. They request an Entra token, exchange it at Google's Security
Token Service for a federated token and use that to act as the `gallery-app` service account, which may only read and
write Firestore data. No Google key exists anywhere. Code: [`app/shared/gcpToken.js`](app/shared/gcpToken.js), trust
configuration: [`infra/gcp/main.tf`](infra/gcp/main.tf).

## Security

- The only application secret is the key that signs share links. Terraform generates it as an *ephemeral* value and
  writes it to Key Vault with a *write-only* argument, so it is not even in the Terraform state.
- Shared keys are disabled on both storage accounts. Everything uses managed identities and roles.
- Photos are private. Browsers get read-only links that expire after 15 minutes.
- GitHub Actions signs in to both clouds through OIDC. The repository variables contain identifiers, not secrets.
- Every pipeline run scans the full Git history with gitleaks.

## Repository

```
app/web        front end (Vite, MSAL, GA4)
app/api        API (Express) and tests
app/function   thumbnail function and tests
app/shared     Firestore client and Azure-to-Google token exchange
infra/bootstrap  remote state, CI identities, Entra ID apps (run once by an administrator)
infra/azure      all Azure resources
infra/gcp        all Google Cloud resources
.github/workflows  pull-request.yml (checks + plan), deploy.yml (apply + deploy)
```

## How to deploy

Needed: Terraform 1.11+, Azure CLI, gcloud, GitHub CLI, an Azure subscription and a Google Cloud project.

1. Sign in with `az login` and `gcloud auth login`, then
   `export GOOGLE_OAUTH_ACCESS_TOKEN=$(gcloud auth print-access-token)`.
2. Export `TF_VAR_subscription_id`, `TF_VAR_tenant_id`, `TF_VAR_gcp_project_id`, `TF_VAR_github_repo` and
   `TF_VAR_github_subject_repo` (shown by `gh api repos/OWNER/REPO/actions/oidc/customization/sub`).
3. First run of `infra/bootstrap`: the state storage does not exist yet, so add a `backend_override.tf` with a `local`
   backend, run `terraform init` and `terraform apply`, delete the file and run
   `terraform init -migrate-state -backend-config=../backend.hcl -backend-config="storage_account_name=..." -backend-config="key=bootstrap.tfstate"`.
4. Set the GitHub repository variables from the bootstrap outputs: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
   `AZURE_SUBSCRIPTION_ID`, `STATE_STORAGE_ACCOUNT`, `GCP_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `ENTRA_API_SCOPE`,
   `ENTRA_WEB_CLIENT_ID` and `GA_MEASUREMENT_ID`.
5. Push to `main`. The pipeline creates both stacks and deploys the API, the function and the front end.
6. Add the web address to `TF_VAR_web_origins` and apply `infra/bootstrap` again so that Entra ID accepts the sign-in.

**Remove everything:** `terraform destroy` in `infra/gcp`, then `infra/azure`, then `infra/bootstrap` (move its state
back to a local backend first, because it holds the state storage itself).

## Created by hand

| What | Why |
| --- | --- |
| Azure subscription, Google Cloud project and GitHub repository | They are the starting point Terraform needs |
| First activation of the Azure resource providers and Google APIs | Needed before the first Terraform run; Terraform manages the Google APIs since then |
| Firestore database | Created once with `gcloud` to check that it works without billing, then **imported** into Terraform, which manages it now |
| Google Analytics property | Not a cloud resource; needs a person to accept the terms of service |
| GitHub repository variables | Identifiers taken from the Terraform outputs |

**Budget alert:** Azure has a USD 5 monthly budget with alerts at 50 % and 100 %. The Google Cloud project has no
billing account, so a budget cannot be created there, and no cost can occur either.

## Cost

| Service | Estimate per month |
| --- | --- |
| Container Registry (Basic) | about USD 5 (USD 0.17 per day) |
| Blob Storage, queue, Event Grid, Key Vault | under USD 0.10 |
| Static Web Apps, Container Apps, Functions, Log Analytics | USD 0 within the free quotas |
| Firestore | USD 0 (free quota, no billing account) |

**Actual cost: USD 0.01** so far, for the container registry (`galleryvlhtmh`, resource group `cloud-odev`). The
screenshot was taken on 13 December 2026, the day the resources were created. Azure reports costs with a delay, so the
final amount for that day will be higher, close to the daily estimate above.

![Azure Cost Management: cost per resource](docs/actual-cost.png)

The other rows belong to unrelated resources in the same Azure subscription. The budget covers the whole subscription,
so its total (USD 0.35 at that time) includes them too. Google Cloud cost nothing, because the project has no billing
account.

## Team

Individual project by **Ömer Faruk Şahin** (20240808011).

Contribution: cloud and analytics accounts, testing of the live application, the merge to `main`, and the demo video.

## What I would improve

- Separate pipeline identities: a read-only one for `plan` and one with write access for `apply`.
- A custom domain and a private network between the API and the storage account.
- A second environment for testing before production.
- Replace Container Registry with a free registry to bring the fixed cost to zero.
