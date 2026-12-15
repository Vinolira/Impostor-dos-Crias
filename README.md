# Impostor Online — v1.2

Jogo de impostor multiplayer para jogar pelo navegador em Android, iPhone, tablet e computador. Os participantes não precisam instalar aplicativo.

## Recursos
- Criação de salas com código e convite por link ou QR Code.
- Até 20 participantes; mínimo de 3.
- Categorias prontas e banco de palavras personalizadas (até 100 palavras).
- Configuração de 1 a 5 impostores, limitada pelo número de jogadores.
- Papéis e palavra enviados individualmente; informações secretas não são incluídas nas atualizações públicas da sala.
- Discussão com temporizador configurável (sem limite, 1, 1:30, 2, 3 ou 5 minutos).
- Votação individual e resultado.
- Placar acumulado: civil ganha 1 ponto ao votar em impostor; cada impostor ganha 2 pontos se não for descoberto.
- Anfitrião pode expulsar jogadores enquanto a sala está no lobby.
- Reconexão por token persistente, inclusive após atualizar a página, com reserva da vaga por 2 minutos.
- Transferência do anfitrião quando ele desconecta.

## Executar no computador
1. Instale Node.js 18 ou superior.
2. Extraia o ZIP e abra um terminal na pasta `impostor-online`.
3. Execute `npm install`.
4. Execute `npm start`.
5. Abra `http://localhost:3000`.

Para outros dispositivos na mesma rede Wi-Fi, use o endereço IP local do computador, por exemplo `http://192.168.0.10:3000`. Libere a porta 3000 no firewall se necessário.

## Executar no Android com Termux
1. Instale Termux por uma fonte confiável (F-Droid ou GitHub oficial).
2. Execute `pkg update && pkg upgrade`.
3. Execute `pkg install nodejs-lts unzip`.
4. Coloque e extraia o ZIP em uma pasta acessível.
5. Entre na pasta do projeto, execute `npm install` e depois `npm start`.
6. Abra `http://localhost:3000` no navegador do próprio aparelho.

Para outros aparelhos na mesma rede Wi-Fi, use o IP local do Android e a porta 3000. O Android pode suspender o Termux em segundo plano; desative a otimização de bateria para o Termux durante a hospedagem.

## Publicar no Render (link público)
O projeto inclui `render.yaml` para facilitar a configuração como serviço Web Node.js no Render.

1. Crie uma conta em https://render.com/.
2. Envie **todo o conteúdo da pasta `impostor-online`** para um repositório GitHub (o arquivo `render.yaml` deve ficar na raiz do repositório).
3. No Render, escolha **New → Blueprint** e conecte o repositório GitHub.
4. O Render reconhecerá o `render.yaml`. Confirme a criação do serviço `impostor-online`.
5. Aguarde o deploy terminar. Abra o endereço HTTPS terminado em `.onrender.com` mostrado pelo Render.
6. Crie uma sala no jogo e compartilhe o link de convite. Os jogadores entram pelo navegador, inclusive em Android e iPhone.

O servidor usa `process.env.PORT`, necessário para plataformas como o Render, e o cliente Socket.IO conecta automaticamente ao mesmo domínio do site. Não configure uma URL fixa de localhost.

**Atenção ao plano gratuito:** o serviço pode entrar em suspensão quando fica sem uso e demorar um pouco para responder ao primeiro acesso. As salas e placares ficam na memória do servidor; se o serviço reiniciar ou suspender, as salas ativas podem ser perdidas. Para partidas, espere o site carregar e crie uma sala nova se o servidor tiver reiniciado.

## Configurações opcionais
- `PORT`: porta HTTP (padrão 3000).
- `DISCONNECT_GRACE_MS`: tempo de reserva da vaga após desconexão, em milissegundos (padrão 120000; mínimo 15000).

## Limitações conhecidas
- Salas e placares ficam na memória do processo. Reiniciar o servidor apaga as salas e sessões.
- O placar é da sala atual e não persiste depois que a sala é encerrada.
- O QR Code usa uma biblioteca carregada de CDN; para gerar QR é necessária conexão à internet no dispositivo anfitrião. O convite por link/código continua disponível sem ela.
- O temporizador encerra o tempo de discussão, mas não força votos nem encerra a votação automaticamente.
- A reconexão reserva o lugar por 2 minutos por padrão; depois disso, a vaga é liberada.

## Segurança e privacidade
O token de sessão é uma credencial de acesso e fica no `localStorage` do navegador. Não compartilhe os dados de armazenamento do navegador. Papéis e palavra são enviados apenas ao socket do respectivo jogador. Use HTTPS em hospedagem pública.
