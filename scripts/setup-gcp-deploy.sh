#!/usr/bin/env bash
# 一次性設定：讓 GitHub Actions 不用金鑰、以 Workload Identity Federation 部署到 Cloud Run。
# 執行完後，把最後印出的兩個值設成 GitHub repo 的 Actions variables。
set -euo pipefail

PROJECT_ID=vue-log-viewer
REPO=carali527/vue-log-viewer
POOL=github
PROVIDER=vue-log-viewer
SA_NAME=github-deployer

PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
SA="$SA_NAME@$PROJECT_ID.iam.gserviceaccount.com"
RUNTIME_SA="$PROJECT_NUMBER-compute@developer.gserviceaccount.com"

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com \
  run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  --project "$PROJECT_ID"

# `gcloud run deploy --source` 會把 image 推到這個 repo。由執行腳本的人先建立，
# 部署用的 service account 只需要 writer 權限，不需要建立 repo 的權限。
gcloud artifacts repositories describe cloud-run-source-deploy --project "$PROJECT_ID" --location asia-east1 >/dev/null 2>&1 ||
  gcloud artifacts repositories create cloud-run-source-deploy --project "$PROJECT_ID" \
    --location asia-east1 --repository-format docker --description "Cloud Run source deploys"

# 1. 部署用的 service account 與權限
gcloud iam service-accounts create "$SA_NAME" --project "$PROJECT_ID" \
  --display-name "GitHub Actions deployer for $REPO"

for role in roles/run.developer roles/cloudbuild.builds.editor \
  roles/artifactregistry.writer roles/storage.admin roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member "serviceAccount:$SA" --role "$role" --condition None --quiet >/dev/null
done

# 部署時要以 Cloud Run 的執行身分（預設的 compute service account）建立 revision
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" --project "$PROJECT_ID" \
  --member "serviceAccount:$SA" --role roles/iam.serviceAccountUser --quiet >/dev/null

# 2. Workload Identity pool 與 GitHub OIDC provider，只信任這個 repo
gcloud iam workload-identity-pools create "$POOL" --project "$PROJECT_ID" \
  --location global --display-name "GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project "$PROJECT_ID" \
  --location global --workload-identity-pool "$POOL" \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition "assertion.repository == '$REPO' && assertion.ref == 'refs/heads/main'"

# 3. 讓這個 repo 的 workflow 可以借用 service account 身分
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository/$REPO" \
  --quiet >/dev/null

echo
echo "到 GitHub → Settings → Secrets and variables → Actions → Variables 新增："
echo "  GCP_WIF_PROVIDER    = projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
echo "  GCP_SERVICE_ACCOUNT = $SA"
