pipeline {
    agent { docker { image 'node:24-bookworm-slim' } }
    stages {
        stage('Dependencies') {
            steps { sh 'npm ci --no-audit --no-fund' }
        }
        stage('Syntax and types') {
            steps { sh 'npm run check' }
        }
        stage('GraphQL scenarios') {
            steps { sh 'npm test' }
        }
        stage('Delivery files') {
            steps { archiveArtifacts artifacts: 'src/gateway/schema.graphql,compose.yaml,deploy/k8s/*.yaml', fingerprint: true }
        }
    }
}
