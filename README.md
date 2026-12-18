# VideoCut Studio

Aplicação web estática (HTML + CSS + JavaScript puro) para **cortar, fatiar e unir vídeos diretamente no navegador**, pronta para ser hospedada no **GitHub Pages** sem Node.js, sem frameworks e sem servidor.

## Recursos

- **100% Local e Privado**: seus vídeos nunca são enviados para nenhum servidor. O processamento acontece no seu próprio dispositivo via WebAssembly (`@ffmpeg/ffmpeg` v0.12 em modo *single-thread*, compatível com GitHub Pages).
- **Armazenamento do Próprio Usuário**:
  - **Leitura direta de arquivos grandes (`WORKERFS`)**: monta o arquivo de vídeo direto do disco sem duplicar todo o arquivo na memória do WebAssembly.
  - **Pasta de Destino no Disco (File System Access API)**: no Chrome/Edge, você pode escolher uma pasta local para salvar seus clipes automaticamente.
  - **IndexedDB (`VideoCutDB`)**: salva suas marcações de Entrada/Saída e fila de segmentos por arquivo (restaurando automaticamente ao reabrir o mesmo vídeo) e mantém uma biblioteca local dos clipes exportados.
  - **Cache API (`videocut-ffmpeg-v1`)**: armazena o núcleo WebAssembly do FFmpeg (~31 MB) no navegador após o primeiro uso para carregamentos futuros quase instantâneos.
  - **`localStorage`**: salva suas preferências de corte e formato.
- **Linha do Tempo Visual**:
  - Miniaturas (*filmstrip*) geradas em `<canvas>`.
  - Alças arrastáveis de **Entrada (`In`)** e **Saída (`Out`)** + seletor de quadro (`-1f` / `+1f`) e entradas exatas `HH:MM:SS.mmm`.
- **Dois Modos de Corte**:
  - **Rápido (`-c copy`)**: sem recodificação, quase instantâneo e 100% sem perda de qualidade.
  - **Preciso (Recodificar)**: corte exato no quadro, com conversão para **MP4 (H.264)**, **WebM (VP8)**, **GIF Animado** ou **MP3 (áudio)**, além de opção para remover áudio e redimensionar (`1080p`, `720p`, `480p`).
- **Múltiplos Segmentos**:
  - Exporte vários trechos separados em lote ou **una todos os segmentos marcados em um único vídeo** (ideal para remover partes indesejadas do meio).
- **Gerador de Vídeo de Teste**: cria um clipe de exemplo localmente no navegador caso você queira testar imediatamente.

## Como Hospedar no GitHub Pages

1. Crie um repositório no GitHub e envie todos os arquivos desta pasta (`index.html`, `.nojekyll`, `css/`, `js/`, `README.md`).
2. No repositório, acesse **Settings → Pages**.
3. Em **Build and deployment**, selecione **Deploy from a branch**, escolha a branch (`main`) e a pasta `/ (root)`.
4. Salve e aguarde alguns segundos — o site estará no ar sem precisar de `npm install`, `build` ou servidor backend.

## Testar Localmente

Como a aplicação usa Web Workers e `Cache API`, abra através de um servidor estático local (por exemplo, Python ou Laragon):

```bash
python -m http.server 8080
```

Depois acesse `http://localhost:8080`.
