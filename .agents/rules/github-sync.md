---
trigger: always_on
---
# Sincronização Automática com GitHub

Sempre que uma alteração ou conjunto de alterações for implementado e **validado com sucesso** (`npm run lint`, `npx eslint firestore.rules`, `npm test`, `npm run build` e/ou verificação no navegador quando aplicável):

1. Faça `git add` das alterações válidas (sem incluir arquivos temporários ou segredos).
2. Faça `git commit` com uma mensagem descritiva no padrão Conventional Commits.
3. Sincronize com o GitHub (`git push origin main`; se o push direto para `main` for bloqueado por política, crie uma branch de feature, faça `git push -u origin <branch>` e abra um Pull Request com `gh pr create`).
4. Informe ao usuário o hash do commit e o link (ou URL do PR) no GitHub.
