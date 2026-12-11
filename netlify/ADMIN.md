# Painel da Jaze Barber

A aplicação pública lê catálogo, reservas e bloqueios pela API do Netlify. As reservas existentes e os links de cancelamento continuam no armazenamento `jaze-bookings`. O painel usa registros próprios nesse mesmo armazenamento. O catálogo atual serve de base até a primeira alteração administrativa.

## Prévia local

Requer Node.js 22.13 ou posterior. Na pasta `netlify`, instale as dependências com `npm ci` e gere os arquivos com `npm run build`. Execute `npm run preview`. O painel abre em http://127.0.0.1:4178/admin. O servidor local usa `netlify/.preview/data.json` e não se conecta às reservas reais. Para testar a API com dados descartáveis, rode `node test-admin.mjs` dentro de `netlify`.

## Primeiro acesso

O e-mail administrativo é `jazebrasil22@gmail.com`. Defina `JAZE_ADMIN_BOOTSTRAP_HASH` no ambiente local ou nas variáveis das Functions do Netlify, conforme o ambiente. Use uma senha temporária distinta em produção. O formato é `sal:hash`, com sal aleatório e hash scrypt de 64 bytes em hexadecimal. Use o comando abaixo no PowerShell para gerar o hash sem digitar a senha na linha de comando do Node.

```powershell
$senhaInicialJaze = Read-Host 'Senha inicial' -MaskInput
$senhaInicialJaze | node -e 'const c=require("node:crypto"), f=require("node:fs"); const s=c.randomBytes(32).toString("hex"); const p=f.readFileSync(0,"utf8").replace(/[\r\n]+$/,""); console.log(s+":"+c.scryptSync(p,s,64).toString("hex"));'
Remove-Variable senhaInicialJaze
```

O primeiro acesso exige uma nova senha de pelo menos 12 caracteres antes de liberar o painel. Depois da troca no ambiente publicado, remova a variável de senha inicial.

## Seja Vip

A página /seja-vip usa os preços do catálogo para calcular quatro usos por serviço com 11% de desconto. O pedido entra como pagamento pendente e abre uma mensagem no WhatsApp. Ative o pacote quando confirmar o pagamento. A fila de encaixes fica na seção Agenda e coloca os clientes VIP com telefone verificado antes dos demais, por ordem de chegada dentro de cada grupo. O barbeiro entra em contato quando houver uma vaga.

## Clientes VIP sem provedor pago

1. No painel, cadastre o nome e o WhatsApp do cliente e ative uma assinatura com início e vencimento.
2. Abra o cliente e use **Gerar código VIP**. O botão seguinte abre a conversa com o telefone cadastrado e o texto preenchido. Confira o destinatário e envie no WhatsApp.
3. O cliente usa o código em **Tenho plano VIP**, na etapa de contato do agendamento. O código expira em 15 minutos, funciona uma vez e só vale para o telefone cadastrado.
4. O navegador pode manter a verificação por 30 dias. O servidor verifica a situação da assinatura para a data agendada em toda cotação e reserva. O valor do plano serve para controle administrativo. Recebimento e renovação são manuais.

## Publicação após validar a prévia

Confirme que as contas de hospedagem estão em modalidade gratuita antes de publicar. A implantação usa a mesma arquitetura do site atual, com Netlify Functions e Blobs e Cloudflare Pages. Publique o backend do Netlify primeiro para preservar os clientes do frontend atual. Em seguida gere os arquivos do Cloudflare com `node cloudflare/build-pages.mjs` na raiz do projeto e publique `netlify/dist` no projeto Pages existente. Repita os testes de leitura e autenticação em produção usando dados próprios de teste. A rota do painel é `/admin`.

O uso está sujeito às cotas gratuitas dos serviços. O site abre o aplicativo do WhatsApp com texto preenchido e o remetente toca em Enviar.
