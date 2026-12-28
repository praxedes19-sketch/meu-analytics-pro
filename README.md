# MeuAnalytics Pro

Seu próprio **Google Analytics pessoal em Python** para acompanhar o tráfego real dos seus sites — com layout dark premium, gráficos interativos, **Mapa Mundi por país**, **volume de buscas**, origens, páginas mais acessadas e feed em tempo real.

Já estruturado em **API REST (FastAPI) + Interface Responsiva / PWA**, pronto para uso no computador agora e para virar **APK Android** no futuro.

## Como rodar no computador

### Opção 1 — 1 clique (Windows)
Dê dois cliques em **`iniciar.bat`**. Ele cria o ambiente virtual `.venv`, instala as dependências na primeira vez e abre o painel automaticamente em `http://127.0.0.1:8000`.

### Opção 2 — Terminal
```powershell
cd "D:\Projetos em Pyton\MeuAnalytics Pro"
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\python run.py
```

## Como conectar seus sites (números 100% reais)

1. Clique em **+ Novo Site** no painel e informe o nome e o domínio (ex: `meusite.com.br`).
2. Copie a tag `<script>` gerada automaticamente:
   ```html
   <script defer src="https://SEU-SERVIDOR/tracker.js" data-site-key="ma_..." data-domain="meusite.com.br"></script>
   ```
3. Cole dentro da tag `<head>` do seu site (HTML, WordPress, React, Next.js, etc.).

> **Importante:** Enquanto o servidor roda em `localhost:8000`, ele coleta visitas locais do seu computador. Para receber visitas reais de usuários da internet nos seus sites publicados, basta hospedar esta pasta em um servidor Python com HTTPS (ex: **Render**, **Railway**, **VPS** ou **Cloudflare Tunnel**) e usar o endereço público no `src` do script.

## Próximo passo: Virar APK Android

Como o backend já expõe tudo em JSON (`/api/sites`, `/api/sites/{id}/stats`) e o frontend já é responsivo com `manifest.json`:
- Ao publicar o servidor online (HTTPS), você pode gerar um **APK Android** em minutos via **Capacitor** ou **Bubblewrap (TWA)** apontando para o seu painel, sem reescrever o backend Python.
