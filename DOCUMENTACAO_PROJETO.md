# Cut And Grave — Documentação Técnica Completa & Handoff para Fase 2 (Antigravity)

> **Propósito deste documento**: Servir como base completa de conhecimento (arquitetura, módulos, motores, banco de dados, rotas de API, decisões técnicas, histórico de correções e backlog de evolução) para dar continuidade ao desenvolvimento do **Cut And Grave** na segunda etapa dentro do **Antigravity**.

---

## 1. Visão Geral do Produto

- **Nome da Aplicação**: **Cut And Grave**
- **Descrição**: Suíte web SaaS completa (Full-Stack + PWA) de **CAD/CAM, validação mecânica 2D/3D, vetorização, geração paramétrica de peças, co-piloto por IA, câmera de alinhamento e controle direto/remoto de máquinas CNC e Laser**.
- **Idioma da Interface**: Português Brasileiro (`pt-BR`).
- **Hardware de Referência Principal** (detalhado em `/docs/REFERENCE_REPOSITORIES.md`):
  - **Máquina**: TwoTrees TTC 450 Pro (`460 × 460 × 80 mm`, ESP32 GRBL, USB Serial `115200 baud`, eixo Z motorizado T8, Wi-Fi, MicroSD).
  - **Módulo Laser**: TwoTrees TC20 20W óptico (`450 nm`, spot `0,08 mm`, foco fixo `8 mm`, Air Assist).
  - **Compatibilidade Multi-Máquina**: Sculpfun/Ortur/Atomstack 20W (`400 × 400 mm`), Creality Falcon / xTool D1 10W (`400 × 415 mm`, grblHAL), CO2 60W Ruida (`600 × 400 mm`), CNC Router/Spindle 500W (`M3/M5` sem laser mode).
- **Referências de Engenharia Permanentes**: Baseado em **LightBurn** + **11 repositórios GitHub de referência** listados em `/docs/REFERENCE_REPOSITORIES.md` (`cnc-craft`, `openpostpro`, `OpenCAMStudio`, `chipload`, `LaserGRBL`, `cnc-simulator`, `grbl`, `gsender`, `cncjs`, `Universal-G-Code-Sender`, `ioSender`).
- **Conta Administradora (RBAC)**: `kakatdb@gmail.com` (exclusiva via Google Sign-In verificado nas regras do Firestore).
- **Projeto Firebase Atual**: `modular-aileron-382721` (configuração em `/firebase-applet-config.json`).

---

## 2. Stack Tecnológica & Arquitetura de Runtime

### 2.1 Frontend
- **Framework**: React 19 + TypeScript + Vite 8 (`@vitejs/plugin-react`).
- **Estilização**: Tailwind CSS v4 (`@tailwindcss/vite`, importado via `@import "tailwindcss";` em `src/index.css`).
- **3D & Geometria**:
  - `three` (`@types/three`) para montagem 3D interativa, texturas de madeira/acrílico, vista explodida e inspeção de encaixes (`Viewport3D.tsx`).
  - `polygon-clipping` para operações booleanas CAD (união, subtração, interseção, solda de texto recortado).
- **Exportação & Utilitários**: `jspdf` (orçamentos em PDF), `jszip` (pacotes de chapas/arquivos), `qrcode` (pareamento rápido do iPhone/monitor remoto), `lucide-react` (ícones).
- **PWA & Offline**: `vite-plugin-pwa` + Workbox (`src/sw.ts`, `src/hooks/usePWAInstall.ts`) com suporte a instalação única na Tela de Início (iOS/Android/Desktop) e recebimento de notificações **Web Push (VAPID)** com a tela bloqueada.

### 2.2 Backend (`server.ts` — 1.838 linhas)
- **Servidor**: Express 4 rodando na porta **`3000`** (`npm run dev` via `tsx server.ts`; produção via `npm run build` + `node server.ts`).
- Em desenvolvimento, o Express monta `vite.middlewares`; em produção, serve o bundle estático de `dist/`.
- **Papéis do Backend**:
  1. **Proxy Seguro da API Gemini** (`/api/ai/*`) usando `@google/genai` com `process.env.GEMINI_API_KEY` (a chave nunca vai para o browser).
  2. **Live Relay SSE de Alta Capacidade** (`/api/live/*`): canal em memória com Server-Sent Events para transmitir quadros da webcam (até 520 KB), G-Code completo (até 1,1 MB) e telemetria a 1 Hz entre PCs e iPhone **sem consumir escritas no Firestore**.
  3. **Sessões de Monitoramento Remoto** (`/api/monitor/*`): streaming/snapshot com token de compartilhamento.
  4. **Web Push Server** (`web-push` com chaves VAPID) para enviar alertas de corte concluído/alarme/cancelado ao iPhone com tela bloqueada (`/api/push/*`).
  5. **Autenticação Server-Side**: `firebase-admin` valida Bearer ID Tokens do Firebase nas rotas protegidas (`requireFirebaseAuth`).

### 2.3 Variáveis de Ambiente (`.env.example`)
| Variável | Obrigatória | Finalidade |
|---|---|---|
| `GEMINI_API_KEY` | Sim (para IA) | Chave server-side do SDK `@google/genai` |
| `APP_URL` | Recomendada | URL pública da aplicação para links/QR codes/callbacks |
| `VAPID_PUBLIC_KEY` | Opcional (Recomendada em prod) | Chave pública VAPID persistente para Web Push |
| `VAPID_PRIVATE_KEY` | Opcional (Recomendada em prod) | Chave privada VAPID persistente para Web Push |
| `VAPID_SUBJECT` | Opcional | Identificador `mailto:` das notificações Web Push |

---

## 3. Guia Completo dos Módulos da Aplicação

A interface desktop principal (`src/App.tsx`, 9.969 linhas) organiza o fluxo de trabalho em **7 módulos principais** na barra superior, somados aos **Viewports 2D/3D/Simulador**, **Modais utilitários**, **Modo iPhone Companion** e **Painel Admin SaaS**.

### 3.1 Módulo `Modelos` (Gerador Paramétrico & Calibração)
- **UI**: `src/components/BoxGeneratorPanel.tsx`
- **Motores**: `src/engine/boxGenerator.ts`, `src/engine/decorativeTrayGenerator.ts`, `src/engine/modelsGenerator.ts`, `src/engine/sheetEngine.ts`
- **Para que serve**: Criar peças prontas para corte a laser com compensação automática de espessura do material, folga (`press`, `glue`, `slip`) e kerf do feixe laser, já distribuídas em chapas (`packPanelsIntoSheets`) e com posicionamento 3D (`transform3D`) pronto para inspeção.
- **Submodos incluídos**:
  1. **Caixa Paramétrica (`box`)**: caixas com diferentes estilos de junção (`finger`, `flex-tabs`, `chamfered`, etc.), tipos de tampa (deslizante, dobradiça, encaixe, sem tampa), divisórias internas configuráveis e furos/alças.
  2. **Bandeja Decorativa (`tray`)**: bandejas com texto frontal recortado e soldado estruturalmente às bordas (`polygon-clipping`), ornamentos laterais, fontes laser e presets de tamanho/frases.
  3. **Catálogo de 11 Modelos Paramétricos (`model`)**:
     - `phone-stand` — **Suporte de Celular & Tablet** (4 peças, ângulo ajustável, passagem de cabo USB, gravação).
     - `headphone-stand` — **Suporte de Headset Gamer** (4 peças, haste reforçada, nervura anti-torção, arco superior).
     - `desk-organizer` — **Organizador de Mesa Inclinado** (6–8 peças, 2 a 4 nichos com divisórias encaixadas).
     - `table-lamp` — **Luminária de Mesa Vazada** (6 peças, base com furo para soquete LED/E27, colar ventilado, 5 padrões vazados).
     - `key-holder` — **Porta-Chaves & Cartas de Parede** (6 peças, bolso frontal, 4 a 7 ganchos inferiores, furos de parede).
     - `coffee-dispenser` — **Dispenser de Cápsulas & Chá** (5–8 peças, Nespresso / Dolce Gusto / Sachês, visor de nível e saída inferior).
     - `wine-bottle-carrier` — **Porta-Garrafa Vinho & Espumante** (5 peças encaixadas: Base do Berço, Laterais e 2 Faces Principais com coroa escalonada, alça para laço, janela vazada, faixa curva gravada e presets para Vinho 750ml / Espumante / Compacta).
     - `laptop-stand` — **Suporte Ergonômico de Notebook** (4 peças: laterais ventiladas com batente frontal + travessas frontal e traseira encaixadas, presets 13–14" / 15–16" / MacBook e ângulo `14°–32°`).
     - `coaster-set` — **Kit Porta-Copos & Suporte** (8–10 peças: suporte de mesa encaixado + 4 ou 6 porta-copos hexagonais, redondos ou quadrados com padrões gravados).
     - `photo-frame` — **Porta-Retrato com Cavalete** (5 peças: moldura frontal gravável, fundo protetor, base de apoio e 2 mãos-francesas, presets 10×15 / 13×18 / 15×21 cm e orientação Retrato/Paisagem).
     - `drawer-organizer` — **Caixa Organizadora com Gaveta** (10 peças: gabinete externo + gaveta deslizante interna com puxador em meia-lua, vão útil em tempo real e animação 3D ao clicar em `Abrir Tampa`).
  4. **Gabaritos de Calibração (`calibration`)**:
     - **Pente de Kerf (`kerf-comb`)** para aferição física de encaixe do material.
     - **Grade Potência × Velocidade (`power-speed-grid`)** para calibração de corte/gravação.

### 3.2 Módulo `Padrões, Foto & Texto` (Estúdio de Arte & CAD)
- **UI**: `src/components/DesignStudioPanel.tsx`, `src/components/PatternPickerModal.tsx`, `src/components/PhotoEngraveAnalyzerCard.tsx`, `src/components/ObjectsBooleansPanel.tsx`
- **Motores**: `src/engine/patternEngine.ts`, `src/engine/photoEngraveOptimizer.ts`, `src/engine/textRasterVectorEngine.ts`, `src/engine/shapesLibrary.ts`, `src/engine/artworkEngine.ts`, `src/engine/cadToolsEngine.ts`, `src/data/laserFonts.ts`, `src/engine/vectorFont.ts`
- **Para que serve**:
  - Aplicar padrões vazados ou gravados sobre peças selecionadas (geometria procedural com margem segura).
  - Preparar e otimizar **fotos para gravação a laser** (análise de histograma/contraste, dithering Floyd-Steinberg/Jarvis/Atkinson, recomendações de velocidade/potência/DPI por material).
  - Inserir **textos gravados ou recortados** com fontes single-line/laser ou raster-to-vector.
  - Desenhar formas da biblioteca (`shapesLibrary.ts`) e executar operações booleanas (`União`, `Subtração`, `Interseção`, `Solda`, `Offset`, `Espelhamento`, `Alinhamento`).

### 3.3 Módulo `Vetorizador` (Imagem → Vetor)
- **UI**: `src/components/VectorizerPanel.tsx`
- **Motor**: `src/engine/vectorizer.ts`
- **Para que serve**: Converter imagens raster (PNG/JPG/logos/silhuetas) em contornos vetoriais limpos (`cut` ou `engrave`), com ajuste de limiar (threshold), simplificação, inversão, remoção de ruído e inserção direta na chapa ativa.

### 3.4 Módulo `Validador` (Engenharia Pré-Corte — Pre-Cut Gate)
- **UI**: `src/components/ValidatorPanel.tsx`
- **Motores**: `src/engine/validator.ts`, `src/engine/vectorRepair.ts`
- **Para que serve**: Auditar geometricamente e mecanicamente todas as peças antes de enviar ao laser, prevenindo perda de material e falhas de montagem.
- **Regras implementadas**:
  - `OPEN_PATH`: contorno de corte aberto (tolerância zero — oferece Auto-Corrigir / Laço Unir).
  - `DUPLICATE_SEGMENT`: linhas sobrepostas/duplicadas no mesmo plano (evita carbonização e folga excessiva).
  - `MICRO_SEGMENT`: segmentos `< 0,18 mm` que engasgam o buffer GRBL.
  - `THIN_WALL`: distância insuficiente entre furo e borda externa.
  - `TINY_HOLE`: furos `< 1,2 mm` incompatíveis com o kerf.
  - `SLOT_KERF_MISMATCH`: **Regra de Ouro** — nenhum rasgo de encaixe pode ser menor que a espessura programada da madeira; valida folga positiva controlada (`+0,03 mm` a `+0,55 mm`, alvo `+0,10 mm`).
  - `OUT_OF_SHEET` / `OUT_OF_BED`: peças extrapolando o tamanho da chapa configurada ou área física da máquina.
  - `FLOATING_ISLAND`: detecta miolos internos soltos dentro de vazados e cria pontes stencil automaticamente no Auto-Corrigir.
  - `OVERLAPPING_CUTOUTS`: detecta vazados se cruzando ou com pontes abaixo do mínimo estrutural.
  - `JOINT_MISMATCH` (Regras 10A, 10B, 10C): verifica se a profundidade das abas bate com a espessura do material, se os rasgos não rompem a borda e se **cada rasgo em uma peça possui uma aba correspondente de mesma largura nas demais peças**.
  - **Auditoria por IA opcional**: envia resumo técnico para `/api/ai/validate-audit` para segunda opinião de engenharia.

### 3.5 Módulo `Co-Piloto IA`
- **UI**: `src/components/CopilotPanel.tsx`, `src/components/AiProposalsPreviewList.tsx`, `src/components/ProjectReferenceBriefCard.tsx`
- **Motores**: `src/engine/laserAdvisor.ts`, `src/engine/hybridImportAiEngine.ts`
- **Backend**: `/api/ai/copilot`, `/api/ai/analyze-import`, `/api/ai/validate-audit`
- **Para que serve**: Consultoria técnica contextualizada ao projeto aberto, sugestões de parâmetros de corte/gravação, geração de propostas de projetos/ajustes e análise inteligente de arquivos DXF/SVG importados.

### 3.6 Módulo `Máquina` (Controle Direto GRBL & Remoto)
- **UI**: `src/components/MachineControlPanel.tsx`, `src/components/EepromEditorModal.tsx`, `src/components/FirstCutSetupModal.tsx`, `src/components/GCodeSimulatorViewport.tsx`, `src/components/RemoteStationConnectModal.tsx`
- **Motores**: `src/engine/grblController.ts`, `src/engine/machineAutoDetect.ts`, `src/engine/cutRecoveryEngine.ts`, `src/engine/soundAlerts.ts`, `src/data/grblEepromCatalog.ts`
- **Para que serve**:
  - Conexão USB Serial direta via **Web Serial API** (Chrome/Edge) com protocolo GRBL v1.1+ / grblHAL / FluidNC / Marlin.
  - Auto-detecção de firmware, leitura e edição segura de parâmetros EEPROM (`$0`–`$132`, incluindo `$30` S-Max e `$32=1` Laser Mode).
  - Jog X/Y/Z, Homing (`$H`), Unlock (`$X`), definição de Origem 3×3 (`Absoluta` / `Posição Atual`).
  - **Framing (Enquadramento)** e **Ponto de Foco (Mira Laser)** com ativação correta de baixa potência (`M3 S...` respeitando `$30`/`$32` e desligamento garantido `M5` ao finalizar).
  - Streaming de G-Code em tempo real com Pause (`!`), Resume (`~`), Soft Reset (`0x18`), estimativa realista de tempo e **Recuperação de Corte** (`cutRecoveryEngine.ts`) a partir de uma linha específica em caso de queda de energia/interrupção.
  - Simulador animado de percurso G-Code (`GCodeSimulatorViewport.tsx`) diferenciando `G0` (deslocamento rápido) e `G1` (corte/gravação) com timeline.
  - **Estações Remotas**: permite que um PC conectado via USB à laser aceite trabalhos disparados de outro PC ou monitorados/pausados pelo iPhone.

### 3.7 Módulo `Câmera` (Alinhamento por Visão Computacional & Monitoramento Remoto)
- **UI**: `src/components/WebcamStudioViewport.tsx`, `src/components/CameraMonitorPanel.tsx`, `src/components/FloatingMonitorPip.tsx`, `src/components/RemoteMonitorStandaloneView.tsx`
- **Motores**: `src/engine/webcamHomography.ts`, `src/engine/webcamCutDetector.ts`
- **Para que serve**:
  - Capturar vídeo de webcam USB local (com seleção de dispositivo flexível `ideal` e fallback automático) ou câmera IP por URL.
  - Calibração por **homografia 4 pontos** para alinhar o plano da câmera com as coordenadas reais (mm) da mesa laser e projetar o desenho sobre a chapa física.
  - Detecção assistida de chapa/corte (`webcamCutDetector.ts`).
  - **Transmissão Remota ao Vivo**: captura contínua fora da tela (elemento `<video>` nunca usa `display: none` para não pausar decodificação de hardware no Chrome/Edge), transmissão de quadros JPEG 640px via Express SSE Relay (0 bytes no Firestore quando na mesma instância) e fallback automático para `remoteLiveFeeds.frameDataUrl` (JPEG 360px ≤ 48 KB a cada 5s) quando o visualizador está em outra URL ou réplica Cloud Run.

### 3.8 Viewports, Importação, Exportação & Ferramentas Transversais
- **Canvas 2D (`Canvas2DViewport.tsx`, `LeftToolRail.tsx`, `ContextualTransformBar.tsx`, `CutsLayersBar.tsx`)**: edição vetorial completa, pan/zoom, seleção múltipla, rotação/escala/alinhamento, ferramenta **Laço Unir** para soldar pontas abertas, medição (`measureEngine.ts`), clipboard em lote (`batchClipboardEngine.ts`), barra de camadas estilo LightBurn (cor, modo Corte/Gravação/Preenchimento, velocidade, potência, passes, Z-Step, Air Assist).
- **Viewport 3D (`Viewport3D.tsx`)**: visualização 3D realista das peças montadas e vista explodida interativa.
- **Importador Universal (`ExternalImportModal.tsx`, `universalImporter.ts`, `cadParsers.ts`, `lacParser.ts`, `threeMfParser.ts`, `projectReassembler.ts`)**:
  - Suporta **SVG**, **DXF**, **3MF**, **LAC**, imagens **PNG/JPG**.
  - **Regra de Preto Chapado**: elementos sólidos em preto chapado (`fill="#000"` / hatch sólido em DXF/SVG) são reconhecidos automaticamente como **Gravação (`engrave`)** e não como corte passante.
  - Limpeza completa de estado ao importar nova versão de um projeto (evita herdar textos ou camadas de projetos anteriores).
- **Exportador & Orçamento (`ExportModal.tsx`, `exporters.ts`, `codeGenerators.ts`, `QuoteModal.tsx`, `quotePdfGenerator.ts`)**:
  - Exportação de **G-Code** (GRBL Laser, grblHAL, FluidNC, Marlin), **DXF**, **SVG**, pacote **ZIP** multi-chapas e **Orçamento em PDF** (área consumida, custo de material/m², tempo de máquina, margem).
- **Bibliotecas (`LibraryModal.tsx`, `GoogleDriveLibraryTab.tsx`, `lib/googleDrive.ts`)**: projetos salvos no Firestore, histórico local (`localStore.ts`), autosave com recuperação (`AutosaveRecoveryModal.tsx`) e integração OAuth client-side com **Google Drive**.
- **Multi-Monitor (`DetachedModuleScreen.tsx`, `FloatingModuleWindow.tsx`, `dualMonitorSync.ts`)**: permite destacar módulos em janelas flutuantes ou segunda tela sincronizada via BroadcastChannel.

### 3.9 Modo iPhone Companion & PWA
- **UI**: `src/components/IphoneCompanionView.tsx`, `src/components/IphoneLiveCutSim.tsx`, `src/components/IphoneWebcamFeed.tsx`, `src/components/IphonePairModal.tsx`
- **Libs**: `src/lib/liveRelay.ts`, `src/lib/remoteStationMerge.ts`, `src/sw.ts`
- **Acesso**: automático em celulares/PWA standalone ou via `/?iphone=1`.
- **Para que serve**: acompanhar cortes ao vivo no celular com visualização da webcam remota (SSE + polling de segurança a cada 2,5s + solicitação automática de quadro), simulação de corte em tempo real sincronizada com a posição do cabeçote, comandos de Pause/Resume/Cancelar e notificações **Web Push** nativas mesmo com a tela do iPhone bloqueada.

### 3.10 Administração SaaS & Controle de Acesso
- **UI**: `src/components/AdminDashboardView.tsx`, `src/components/LoginGateScreen.tsx`, `src/components/AccountAuthModal.tsx`
- **Para que serve**: painel restrito ao admin (`kakatdb@gmail.com`) para gerenciar contas, planos (`free`, `pro`, `studio`), limites personalizados de projetos/câmeras, política global de login obrigatório (`appConfig/access`) e visualização dos logs imutáveis de auditoria (`auditLogs`).

---

## 4. Mapeamento da Estrutura de Arquivos

```text
/
├── server.ts                         # Backend Express (IA Gemini, Live Relay SSE, Monitor, Web Push VAPID, Vite/SPA)
├── metadata.json                     # Metadados do app, permissões (camera) e capabilities
├── package.json                      # Dependências e scripts (dev, build, start, lint)
├── vite.config.ts                    # Configuração Vite + Tailwind + vite-plugin-pwa
├── firestore.rules                   # Regras de segurança TDD (769 linhas, 12 coleções)
├── firebase-blueprint.json           # Schema formal das entidades e coleções Firestore
├── firebase-applet-config.json       # Configuração pública do projeto Firebase
├── security_spec.md                  # Especificação de segurança e "Dirty Dozen"
├── docs/REFERENCE_REPOSITORIES.md    # Hardware de referência + 11 repositórios GitHub + LightBurn
├── DOCUMENTACAO_PROJETO.md           # Este documento de handoff para o Antigravity
└── src/
    ├── App.tsx                       # Orquestrador principal de estado, módulos, sync remoto e layout (~9.969 linhas)
    ├── main.tsx                      # Bootstrap React + ErrorBoundary + registro PWA
    ├── sw.ts                         # Service Worker customizado (Workbox precache + Web Push + notificationclick)
    ├── index.css                     # Estilos globais Tailwind v4 + variáveis de tema
    ├── types/cad.ts                  # Todos os tipos TypeScript de CAD, CAM, GRBL, SaaS e sync remoto
    ├── data/
    │   ├── presets.ts                # Perfis padrão de máquinas, materiais e camadas de corte
    │   ├── grblEepromCatalog.ts      # Catálogo documentado de parâmetros EEPROM GRBL ($0..$132)
    │   └── laserFonts.ts             # Definições de fontes para gravação/recorte laser
    ├── hooks/
    │   └── usePWAInstall.ts          # Controle de prompt de instalação PWA
    ├── lib/
    │   ├── firebase.ts               # SDK Firebase Auth/Firestore, CRUD das 12 coleções, dedupe de auditLogs
    │   ├── liveRelay.ts              # Cliente SSE Relay + coalescer de push + mergeLiveFeeds + Web Push client
    │   ├── remoteStationMerge.ts     # Merge Firestore + Relay, TTL online (6 min), detecção modo mobile
    │   ├── googleDrive.ts            # Integração Google Drive (OAuth client-side)
    │   ├── instanceIdentity.ts       # Identificação estável da estação/dispositivo
    │   └── localStore.ts             # Persistência local (preferências, projetos/autosave offline)
    ├── engine/                       # 35 motores puros de CAD/CAM/GRBL/Visão/IA (sem dependência de UI)
    └── components/                   # 47 componentes React modulares (Viewports, Painéis, Modais, iPhone, Admin)
```

---

## 5. Rotas da API Backend (`server.ts`)

| Grupo | Método & Rota | Auth | Função |
|---|---|---|---|
| **Saúde** | `GET /api/health` | Pública | Status do servidor |
| **IA Gemini** | `POST /api/ai/copilot` | Proxy server | Chat/consultoria técnica laser e geração de ações |
| **IA Gemini** | `POST /api/ai/analyze-import` | Proxy server | Análise inteligente de geometrias/arquivos importados |
| **IA Gemini** | `POST /api/ai/validate-audit` | Proxy server | Auditoria de engenharia complementar ao Validador |
| **Live Relay** | `POST /api/live/ticket` | Firebase Bearer | Emite ticket efêmero para abrir SSE (registra papel desktop/mobile) |
| **Live Relay** | `GET /api/live/stream?ticket=...` | Ticket | Stream SSE em tempo real (`feeds` e `viewers`) |
| **Live Relay** | `GET /api/live/stations` | Firebase Bearer | Lista instantânea de feeds ativos (usado no polling de segurança 2,5s) |
| **Live Relay** | `POST /api/live/station/:stationId` | Firebase Bearer | Publica telemetria, frame JPEG (≤520 KB) e G-Code (≤1,1 MB) |
| **Live Relay** | `POST /api/live/station/:stationId/command` | Firebase Bearer | Envia comando remoto de câmera (`start`, `stop`, `snapshot`) |
| **Live Relay** | `DELETE /api/live/station/:stationId` | Firebase Bearer | Remove estação do relay ao encerrar |
| **Monitor** | `POST /api/monitor/session` | Sessão | Cria sessão compartilhável de monitoramento remoto |
| **Monitor** | `POST /api/monitor/:sessionId/push` | Token | Envia frame/status para sessão compartilhada |
| **Monitor** | `GET /api/monitor/:sessionId/stream` | Token | SSE da tela de monitoramento avulsa |
| **Monitor** | `GET /api/monitor/:sessionId/snapshot` | Token | Último snapshot da sessão |
| **Monitor** | `DELETE /api/monitor/:sessionId` | Token | Encerra sessão de monitoramento |
| **Web Push** | `GET /api/push/public-key` | Firebase Bearer | Retorna chave pública VAPID |
| **Web Push** | `POST /api/push/subscribe` | Firebase Bearer | Registra inscrição Push do iPhone/Android/Desktop |
| **Web Push** | `POST /api/push/unsubscribe` | Firebase Bearer | Remove inscrição Push |
| **Web Push** | `POST /api/push/notify` | Firebase Bearer | Dispara alerta push (corte concluído, alarme, cancelado) |
| **Web Push** | `POST /api/push/test` | Firebase Bearer | Envia notificação push de teste |

---

## 6. Arquitetura de Banco de Dados (Firestore) & Segurança

### 6.1 Coleções Firestore (12 coleções com schema estrito em `firestore.rules`)
1. `/projects/{projectId}` — Projetos CAD/CAM salvos (até 200 KB de `svgSource`, camadas, specs paramétricas, tags).
2. `/materials/{materialId}` — Presets customizados de materiais, kerf, velocidades, potências e custo/m².
3. `/machines/{machineId}` — Perfis customizados de máquinas laser/CNC.
4. `/users/{userId}` — Contas SaaS, roles (`user` | `admin`), plano (`free` | `pro` | `studio`), status e quotas.
5. `/plans/{planId}` — Definições dos planos SaaS editáveis apenas pelo Admin.
6. `/monitorSessions/{sessionId}` — Metadados leves de sessões de monitoramento (sem vídeo).
7. `/auditLogs/{logId}` — Log **append-only imutável** (`update: false`, `delete: false`), leitura exclusiva do Admin.
8. `/remoteStations/{stationId}` — Estações (PCs) cadastradas para receber trabalhos remotos.
9. `/remoteJobs/{jobId}` — Fila de trabalhos G-Code remotos (`queued`, `running`, `paused`, `completed`, `failed`, `cancelled`) + comandos remotos.
10. `/appConfig/{configId}` — Política de gate de acesso (`appConfig/access`, sem PII).
11. `/remoteWorkspaces/{stationId}` — Sincronização bidirecional de workspace entre PCs (até 650 KB).
12. `/remoteLiveFeeds/{stationId}` — Canal de metadados, comando remoto de câmera e fallback compacto de frame (≤ 145 KB) e G-Code (≤ 160 KB).

### 6.2 Princípios de Segurança (`security_spec.md` & `firestore.rules`)
- Default-deny global (`allow read, write: if false`).
- Isolamento rigoroso por `ownerId == request.auth.uid` e e-mail verificado (`isVerified()`).
- Campos imutáveis (`ownerId`, `createdAt`) e timestamps obrigatoriamente iguais a `request.time`.
- Whitelist de chaves (`hasOnly`) e teto de tamanho em todas as strings e arrays (prevenção contra payload overflow / Denial of Wallet).
- Escalonamento de privilégios bloqueado: apenas `kakatdb@gmail.com` autenticado via `google.com` tem `isAdmin() == true`.

### 6.3 Otimização de Consumo do Banco (>95% de redução de escritas)
Para evitar estourar cotas do Firestore Spark/Blaze:
- **`remoteStations` heartbeat**: aumentado de `25s` para **`180s` (3 minutos)**, pula abas ocultas (`visibilityState === 'hidden'`), deduplica estados inalterados com debounce de `1,5s`; `STATION_ONLINE_TTL_MS` ajustado proporcionalmente para **`360s` (6 minutos)**.
- **`remoteWorkspaces`**: só sincroniza (payload até 650 KB) quando há efetivamente outro dispositivo conectado/controlando (`isControllingRemote || remoteRelayViewerCount > 0`), com debounce elevado de `1,1s` para **`4,5s`**.
- **`remoteLiveFeeds` durante cortes**: checkpoints no Firestore reduzidos de `4s` para **`25s`** (telemetria em tempo real 1 Hz trafega exclusivamente no Express SSE Relay).
- **`remoteLiveFeeds.frameDataUrl`**: permanece `null` no Firestore quando o visualizador está na mesma instância Express SSE (0 bytes de vídeo no banco); só escreve JPEG compacto 360px (≤ 48 KB) a cada `5s` quando há demanda remota ativa e `remoteRelayViewerCount === 0` (fallback cross-URL / multi-réplica).
- **`auditLogs`**: deduplicação em memória de **`15 segundos`** (`AUDIT_LOG_DEDUPE_MS`) para eventos idênticos repetidos.

---

## 7. Histórico Cronológico de Interações, Diagnósticos e Evoluções

Resumo fiel das entregas, correções e decisões construídas ao longo do desenvolvimento até o momento:

1. **Base CAD/CAM, Hardware TwoTrees & Matriz de Referências**:
   - Estruturação completa da suíte **Cut And Grave** alinhada à **TwoTrees TTC 450 Pro + TC20 20W**, LightBurn e os 11 repositórios GitHub de referência (`/docs/REFERENCE_REPOSITORIES.md`), incluindo geradores paramétricos, camadas, validação pré-corte, simulador G-Code, Web Serial GRBL, 3D Three.js, Co-Piloto IA, Google Drive e PWA iPhone Companion.
2. **Reconhecimento de Preto Chapado em DXF/SVG → Gravação**:
   - Implementada detecção inteligente no importador (`cadParsers.ts` / `universalImporter.ts`) para interpretar automaticamente elementos preenchidos em preto chapado (fill/hatch sólido) como operações de **gravação (`engrave`)** em vez de corte passante.
3. **Resolução de Tela Branca, Rate Exceeded (429) e Travamento de Carregamento**:
   - Diagnosticados loops de requisições/SSE causando `429 Rate Exceeded` e travamentos por cache antigo de Service Worker/PWA.
   - Implementados cooldown automático em respostas `429` (`triggerRateLimitCooldown`), backoff exponencial no SSE, jitter inicial de conexão, proteção de inicialização com tela de recuperação de cache e `ErrorBoundary`.
4. **Estabilidade entre Módulos, Importação Limpa & Controle Real de Laser (Framing + Ponto de Foco)**:
   - Corrigidos vazamentos de estado ao alternar entre módulos e ao importar novas versões de um projeto (limpeza completa de textos/elementos residuais do projeto anterior).
   - Corrigidos os comandos de **Framing** e **Ponto de Foco (Mira)** no controlador GRBL (`grblController.ts` / `MachineControlPanel.tsx`) para acionar corretamente o laser em baixa potência configurada e desligá-lo com segurança (`M5`) ao concluir.
   - Validação end-to-end de todos os módulos e consistência geral da aplicação.
5. **Correção Definitiva da Webcam Remota (PC → iPhone e PC → PC)**:
   - **4 causas raiz identificadas e corrigidas**:
     1. `<video ref={webcamVideoRef}>` usava `className="hidden"` (`display: none`), fazendo Chrome/Edge pausarem a decodificação de quadros fora da aba Câmera → substituído por posicionamento offscreen visível ao decoder (`fixed -left-[9999px] -top-[9999px] w-[320px] h-[180px] opacity-0 pointer-events-none`).
     2. `handleStartWebcam` usava `{ deviceId: { exact } }` (causando `OverconstrainedError` ao trocar porta USB) e não aguardava `readyState >= 2` → alterado para `{ ideal }` com fallback `{ video: true, audio: false }`, espera até 800ms de `loadeddata/playing` e envio imediato do primeiro quadro (`forceFrame: true`), suportando tanto webcam USB quanto câmera IP URL.
     3. `pushStationLiveRelay` descartava silenciosamente pushes concorrentes (`pushInFlight`) → substituído por coalescer de 1 slot (`pendingRelayPush`) preservando `frameDataUrl`, `simGcodeCompact` e `clearCameraCommand`.
     4. Quando PC e iPhone estavam em URLs/instâncias diferentes (ex.: Dev vs. Shared ou réplicas distintas Cloud Run), o SSE em RAM reportava `remoteRelayViewerCount === 0` e nenhum quadro era transmitido → criado lease de demanda remota (`remoteCameraDemandUntilRef`, 10 min) com fallback automático para Firestore (`frameDataUrl` 360px ≤ 48 KB a cada 5s), polling HTTP de segurança de `2,5s` no iPhone e no Desktop remoto, solicitação automática de quadro ao abrir a visualização e botão manual *"Solicitar Quadro Agora"*.
6. **Auditoria & Redução de >95% no Consumo do Banco de Dados (Firestore)**:
   - Mapeados os 5 maiores consumidores de cota (`remoteStations` a cada 25s, `remoteWorkspaces` 630 KB a cada 1,1s mesmo sem viewer, `remoteLiveFeeds` a cada 4s, `auditLogs` sem throttle e `svgSource` 200 KB).
   - Aplicadas todas as otimizações descritas na Seção 6.3, preservando a opção de migração futura para **Cloud SQL (PostgreSQL)** caso o usuário deseje escalar para banco relacional maior.
7. **Novo Modelo Paramétrico: Porta-Garrafa Vinho & Espumante (`wine-bottle-carrier`)**:
   - Criado a partir de imagem de referência enviada pelo usuário (embalagem em compensado para garrafa de vinho/espumante com coroa escalonada, alça p/ laço de fita, janela vazada de flocos de neve, faixa curva gravada e berço quadrado de encaixe).
   - Integrado em `src/types/cad.ts`, `src/engine/modelsGenerator.ts` e `src/components/BoxGeneratorPanel.tsx` (incluindo novo padrão `'snowflakes'` também disponível na Luminária).
8. **Auditoria Completa, Otimização do Validador, 4 Novos Modelos e Suíte `npm test`**:
   - **Bugs corrigidos**: erro `TS2430` em `src/engine/grblController.ts` (`NavigatorWithSerial` com `Omit<Navigator, 'serial'>`), sobreposição de múltiplas chapas em `exportToSvg`/`exportToDxf` (`src/engine/exporters.ts`), ferragem M2/M3 e tag `t-slot-bolt` nas caixas `t-slot` (`src/engine/boxGenerator.ts`), ponte fina do `phone-stand` compacto em MDF 6mm (`src/engine/modelsGenerator.ts`), e marcação `source: 'pattern'`/`open-pattern-slit` em `src/engine/patternEngine.ts`.
   - **Validador & Auto-Corrigir otimizados** (`cadParsers.ts`, `vectorRepair.ts`, `validator.ts`, `ValidatorPanel.tsx`, `App.tsx`): deduplicação ordem-independente de linhas/loops e remoção de esporas `A→B→A` antes do encadeamento, soldagem entre múltiplos painéis (`stitchOpenContoursAcrossPanels`), detecção estrita de rasgos (`isTrueRectangularSlot`, eliminando falsos positivos em textos recortados como na `Bandeja Decorativa`), limpeza de micro-segmentos `< 0.20 mm` (incluindo fechamento), união booleana de vazados sobrepostos (`polygon-clipping`), conversão automática de `TINY_HOLE` para gravação, deslocamento de `THIN_WALL`, rotação automática 90° no re-nesting, calibração `±22%` de comprimento de rasgo, convergência em até 3 passes, botões individuais **`Corrigir`** e **`Ajustar p/ X.X mm`**.
   - **4 novos modelos paramétricos** (elevando o catálogo de 7 → 11 e a galeria para **13 modelos**): `laptop-stand`, `coaster-set`, `photo-frame` e `drawer-organizer` (com gaveta deslizante animada no 3D via `Abrir Tampa`).
   - **Suíte automatizada**: criado `scripts/verify-engines.ts` (`npm test`) validando 64 caixas, 612 combinações dos 11 modelos, 92 padrões, torture tests do Validador/Auto-Corrigir, round-trip DXF multi-chapa e G-Code nos 4 pós-processadores.
9. **65 Modelos Validados na Galeria, Correção Definitiva de Rotação 2D→3D/Pattern, Importação Multiparte Individual e Melhorias de Build**:
   - **+52 novos modelos paramétricos** (`src/engine/modelGeometryHelpers.ts`, `src/engine/extendedModelsCatalog.ts`, `src/engine/modelsGenerator.ts`, `src/types/cad.ts`): 12 arquétipos mecânicos validados (`tiered-riser`, `angled-cradle`, `slot-rack`, `compartment-caddy`, `countertop-display`, `openwork-lantern`, `cross-sculpture`, `wall-holder`, `specialty-box`, `kitchen-coffee`, `gaming-tabletop`, `planter-shadow`) elevando o catálogo para **63 modelos paramétricos** (**65 itens** na galeria com `Caixa Paramétrica` e `Bandeja Decorativa`). Todos com encaixes calibrados (`slotT = computeSafeSlotWidthMm(t, clearance)`, profundidade de aba = `t`, furos decorativos marcados `source: 'pattern'`) e simulação 3D (`transform3D`) completa.
   - **Galeria com busca & categorias** (`src/components/BoxGeneratorPanel.tsx`): barra de busca instantânea (`Buscar entre 65 modelos...`), abas com contagem ao vivo (`Todos (65)`, `Caixas (10)`, `Suportes (12)`, `Organizar (18)`, `Decoração (25)`), grid rolável e seletor de vazado/compartimentos para os novos modelos.
   - **Correção definitiva de rotação/espelhamento 2D → 3D e Patterns**: adicionado `PanelSheetTransform2D` opcional em `CadPanel` (`src/types/cad.ts`), helpers ortonormais em `src/engine/cadToolsEngine.ts`, sincronização em `src/engine/sheetEngine.ts` e `src/engine/projectReassembler.ts`. O `Viewport3D.tsx` (`buildPanelMesh`) reconstrói a geometria canônica via `toCanonicalPoint` (removendo o antigo `rotateZ(rotationDeg)` que desalinhava peças assimétricas/giradas). O `patternEngine.ts` (`generatePatternPathsForPanel`) agora gera e recorta patterns no espaço canônico da peça usando `polygon-clipping` contra o contorno externo real com margem (cápsulas convexas CCW) e zonas de exclusão ao redor dos rasgos estruturais.
   - **Importação multiparte real & painel `Objetos` individual** (`src/engine/cadParsers.ts`, `src/engine/lacParser.ts`, `src/components/ObjectsBooleansPanel.tsx`, `src/App.tsx`): `decomposePathsIntoPanels` ganhou deduplicação, encadeamento progressivo (`0.2→0.8→1.8 mm`), detecção/desempacotamento de moldura externa da chapa (mesmo quando peças internas possuem furos de profundidade 2), limite ampliado (`maxParts = 240`), fallback por clustering espacial e preservação de nomes de camada/grupo. Adicionados `canSplitPanelIntoParts` / `splitPanelIntoSeparateParts`, abertura automática do painel `Objetos` após importar, toggle multi-chapa (`Chapa X` / `Todas`), badges de rotação/pattern e botões por peça (`Pattern`, `Girar +90°`, `Separar Peças`).
   - **Melhorias de plataforma**: adicionado `dev-dist/` ao `.gitignore`; `vite.config.ts` atualizado com `import.meta.dirname` e `manualChunks` dedicados (`vendor-geom`, `engine-patterns`, `engine-models`, `engine-importers`); removido dynamic import ineficaz de `universalImporter.ts` em `src/App.tsx`.
10. **Evoluções CAM/CAD, Hardware, 3D Slicer, Lote CSV, Nós/Pontes e Web Worker (Pilares 1–4, sem SaaS/Redis/Marketplace/VAPID)**:
   - **Tipos & Compatibilidade** (`src/types/cad.ts`): todos os novos campos opcionais (`?`) para retrocompatibilidade total com `.lac` e Firestore (`LidType` inclui `'living-hinge'`, `DrawToolMode` inclui `'node-edit' | 'tabs-edit'`, `manualTabFractions`, `arcBendDeg`, `arcRadiusMm`, parâmetros CAM/CNC em `CutLayerConfig`, `effectiveSpeedMmMin`/`heatIntensity` em `GCodeSegment`, métricas em `GCodeProgram`, e interfaces `RotaryAxisConfig`, `CncRouter25DConfig`, `WifiControllerConfig`, `ScrapFreeZone`).
   - **Pilar 1 — CAM Avançado & Otimização**:
     - `src/engine/camAdvancedEngine.ts` + `src/engine/exporters.ts` + `src/components/CutsLayersBar.tsx` + `src/components/GCodeSimulatorViewport.tsx`: compensação direcional de kerf (protegendo rasgos estruturais pela Regra de Ouro), corte de linha comum (`commonLineCutting`), `leadInMm`, `overcutMm`, prioridade de pontes manuais (`manualTabFractions`), cinemática trapezoidal GRBL (`$120/$121` → `kinematicSeconds`) e **Mapa de Calor M4** no simulador.
     - `src/engine/trueShapeNester.ts`: nesting poligonal multi-ângulo com encaixe dentro de furos internos (`nestedInHolesCount`) e em zonas de retalho detectadas por câmera (`ScrapFreeZone`).
   - **Pilar 2 — Design, Produção & Edição Direta**:
     - `src/engine/nodeEditorEngine.ts` + `src/components/LeftToolRail.tsx` + `src/components/Canvas2DViewport.tsx`: modos **`Nós`** (arrastar vértices, inserir ponto na aresta, duplo clique p/ suavizar canto, `Del`/botão direito p/ remover) e **`Pontes`** (clique em contornos fechados de corte p/ adicionar/remover holding tabs manuais visíveis em âmbar).
     - `src/engine/slotTabResizer.ts` + `src/components/SlotResizerModal.tsx`: recálculo em 1 clique de furos, rasgos internos e abas externas (`3→6mm`, `3→2.8mm`) preservando a Regra de Ouro (`>= espessura`).
     - `src/engine/vectorFont.ts` + `src/components/DesignStudioPanel.tsx`: **Texto em Arco** (`arcBendDeg` `-360°..+360°` + presets) para fontes vetoriais cacheadas e stroke CNC com subdivisão suave.
     - `src/engine/csvBatchEngine.ts` + `src/components/CsvBatchModal.tsx`: produção em lote com dados variáveis (`,`, `;`, TSV ou 1 por linha, placeholders `{{coluna}}`, até 100 cópias, nesting True-Shape).
     - `src/engine/boxGenerator.ts` + `src/components/BoxGeneratorPanel.tsx`: caixa **`Curva (Living Hinge)`** com fendas alternadas (`source: 'pattern'`, `label: 'open-pattern-slit'`), laterais arredondadas e frente encaixada (`0` erros de validação/G-Code em MDF 3mm e 6mm).
     - `src/components/Viewport3D.tsx`: barra flutuante de ações rápidas da face selecionada no 3D (`Pattern`, `+ Texto`, `Girar 2D +90°`, `Encaixes`).
     - `src/components/ContextualTransformBar.tsx`: atalhos diretos para `True-Shape`, `Encaixes`, `CSV` e `Dogbones`.
   - **Pilar 3 — Hardware, Eixo Rotativo, CNC 2.5D & Visão**:
     - `src/engine/wifiController.ts`: cliente WebSocket FluidNC/ESP3D/MKS DLC32 + upload HTTP `/upload` para MicroSD (`$SD/Run`).
     - `src/engine/rotaryEngine.ts`: modo Roletes/Mandril (`stepsPerRotationMm`, escala real `Y` ou eixo dedicado `A` em graus + macro de teste de 1 volta).
     - `src/engine/cncRouter25DEngine.ts`: alívios **Dogbone/T-Bone** em cantos internos 90°, geração de bolso (`pocket`) e emissão G-Code 2.5D multi-passe (`Safe Z` + mergulho Z).
     - `src/components/MachineControlPanel.tsx`: cartões recolhíveis `shrink-0` para **Wi-Fi / FluidNC & MicroSD**, **Eixo Rotativo**, **CNC Router 2.5D** e **Modo Leve (Performance)**.
     - `src/engine/printCutScrapEngine.ts` + `src/components/WebcamStudioViewport.tsx`: folha SVG **Print & Cut** com 4 miras (`reg-M1..M4`), detecção de miras e **Modo Retalho** com overlay esmeralda + botão `Encaixar Projeto nos Retalhos`.
   - **Pilar 4 & Performance — Fatiador 3D & Web Worker**:
     - `src/engine/meshSlicer3DEngine.ts` + `src/components/MeshSlicerModal.tsx` + `src/components/ExternalImportModal.tsx`: 4 malhas demo embutidas (`Vaso`, `Esfera`, `Coração`, `Toroide`) + upload `.STL`/`.OBJ`, modos **Camadas Empilhadas (Z)** (furos guia Ø3.2mm) e **Grade Waffle (X/Y)** (entalhes exatos via `polygon-clipping` + `cleanClosedLoop` sem micro-segmentos).
      - `src/workers/cadGeometryWorker.ts` + `src/engine/cadWorkerClient.ts`: offloading em Web Worker para `true-shape-nest`, `slice-mesh-3d`, `validate-panels` e `generate-gcode` com fallback síncrono em Node/SSR/testes.
11. **Otimização de Fotografia p/ Madeira, Validação de Acesso Remoto, Simulação Mobile em Tempo Real & Inspeção Multi-Quadro de Câmera Remota**:
    - **Motor de Fotografia p/ Madeira & Raster Single-Sweep** (`src/types/cad.ts`, `src/engine/photoEngraveOptimizer.ts`, `src/engine/artworkEngine.ts`, `src/engine/exporters.ts`, `src/engine/vectorizer.ts`):
      - Eliminado o truncamento silencioso `maxSegments = 2600` em `artworkEngine.ts` que cortava a base de fotos densas; resolução elevada para até `240×340` com ponte adaptativa de gaps `1px`/`2px` garantindo cobertura vertical completa `0..1`.
      - Adicionada compensação térmica **Anti-Carbonização (`dotGainCompPct`)**, realce de micro-contraste local via imagem integral `O(cols×rows)` (`localDetailPct`), **5 perfis calibrados p/ madeira** (`WOOD_PHOTO_PRESETS`: `Auto IA`, `Retrato MDF`, `Compensado`, `Madeira Dura`, `Brasão`), funções puras testáveis em Node (`analyzeRgbaBuffer`, `computeOptimalPhotoRecipeFromStats`, `renderPhotoEngraveFromRgba`) e gerador embutido de foto de calibração (`generateWoodSamplePhotoRgba` / `generateWoodSamplePhotoDataUrl`).
      - `exporters.ts` atualizado para extrair blocos densos horizontais de gravação (`>= 10` segmentos por painel) do `optimizeGroup` `O(N²)`, emitindo varredura horizontal contínua (*single-sweep*) com **`S0` inline** nos espaços brancos e **1 rampa de overscan por linha** (sempre emitindo `X` e `Y` em cada `G0`/`G1`), com `0` alertas nos 4 pós-processadores.
    - **UI de Foto em Madeira** (`src/components/PhotoEngraveAnalyzerCard.tsx`, `src/components/DesignStudioPanel.tsx`, `src/components/VectorizerPanel.tsx`): barra de perfis de madeira em 1 clique, botão **`Testar Foto de Calibração p/ Madeira (1-Clique)`**, slider de densidade `50..220` linhas com leitura física **`mm/linha` e `LPI`**, controles manuais de **Anti-Carbonização** e **Realce de Detalhes Locais** e comparativo **Antes / Depois**.
    - **Acesso Remoto & Ponte Local do Navegador** (`src/lib/localCompanionBridge.ts`, `src/App.tsx`):
      - Corrigido `gcodeSig` em `App.tsx` (incluindo `isCutting`, `startedAtMs` e `activeLayerName`), cache `snapshotImgCacheRef` e `handleIncomingCameraCommandRef` para evitar closures obsoletas nos listeners SSE/Firestore/BroadcastChannel.
      - Comando remoto `'snapshot'` captura 1 quadro imediato sem travar lease de 10 minutos na webcam; `'start'` mantém streaming 1 FPS mesmo sem webcam USB física usando quadros virtuais de inspeção da mesa (`renderProcessInspectionFrameSync`: Webcam USB → Câmera IP → Foto da Mesa + mira laser → Mesa virtual em madeira com progresso G-Code e HUD).
      - Criado `src/lib/localCompanionBridge.ts` (`BroadcastChannel` + `localStorage`, preservando intactos `firestore.rules` e `requireFirebaseAuth`) + `createDemoLiveCutFeed` para validação e acompanhamento local instantâneo entre abas Desktop ↔ `?iphone=1`.
    - **Simulação Mobile em Tempo Real & Inspeção Multi-Quadro** (`src/components/IphoneLiveCutSim.tsx`, `src/components/IphoneWebcamFeed.tsx`, `src/components/IphoneCompanionView.tsx`, `src/components/RemoteMonitorStandaloneView.tsx`):
      - Corrigido salto diagonal do cabeçote (`headPos`) em `IphoneLiveCutSim.tsx` interpolando suavemente ao longo de `activeSegment` (com DRO real exibido no rodapé via `droDisplayPos`) e renderização em lote (`beginPath`/`stroke`) acima de `3500` segmentos para 60 FPS em fotos densas.
      - Adicionado cartão **`Modo Local / Teste Instantâneo`** em `IphoneCompanionView.tsx` (detecção automática de estação local aberta + **`Simular Corte + Câmera Remota (Demo ao Vivo)`**), com proteções nulas para `user?.email`.
      - Adicionados controles sempre visíveis em `IphoneWebcamFeed.tsx` (**`Capturar Quadro`**, **`3 Quadros (Progresso)`**, **`Ao Vivo 1 FPS`**) e faixa de miniaturas com carimbo de hora (**`Quadros Capturados do Processo (x/6)`**), além de **`Atualizar Quadro Agora`** e miniaturas (`x/4`) em `RemoteMonitorStandaloneView.tsx`.

---

## 8. Estado Atual & Recomendações Estratégicas para a Fase 2 (Antigravity)

### 8.1 Estado Atual (Verificado)
- `npm run lint` (`tsc --noEmit`), `npx eslint firestore.rules`, `npm test` (**`53/53 passed`** — Seções 1 a 11: 64 caixas, **2.484 combinações dos 63 modelos**, 92 padrões, roundtrip 2D→3D `< 0.05 mm`, contenção de pattern, decomposição multiparte, DXF round-trip, 252 programas G-Code, Seção 10 completa e **Seção 11: otimização/anti-carbonização de foto em madeira, varredura 180 linhas sem truncamento `0..1`, raster single-sweep com 1 overscan/linha e `S0` inline nos 4 pós-processadores, round-trip/merge do relay remoto e HUD/ticker demo**) e `npm run build` (`2.62s` + `cadGeometryWorker` + PWA SW `dist/sw.js` `55ms`): **100% passando com 0 erros**.
- Navegador ao vivo (`http://localhost:3000` e `http://localhost:3000/?iphone=1`): validados **`0` erros de console/página**, **`Testar Foto de Calibração p/ Madeira (1-Clique)`** (`99% nitidez`, `254 DPI`, `Retrato MDF`/`Compensado`, sliders `160 linhas · 0.36 mm/linha (71 LPI)`, `Anti-Carbonização 38%`, `Realce Local 52%`, `Antes / Depois`, aplicação `3000 mm/min · 35% · Overscan 2.5mm`), modais de acesso remoto (`Conexão Rápida · PC Remoto da Oficina` e `Câmera & Monitor → Remoto`), corte ativo no **GRBL Virtual** (`Run`), modo mobile `?iphone=1` (`ESTAÇÃO DETECTADA`, `Simulação G-Code ao Vivo` avançando em tempo real com coordenadas e peça ativa) e inspeção de câmera remota (`Capturar Quadro`, `3 Quadros (Progresso)` e faixa `Quadros Capturados do Processo (4/6)`).
- Validador mecânico e de conectores: **0 pendências** em todos os **65 modelos** da galeria + **Living Hinge** (MDF 3mm/6mm) + **Fatiador 3D** (`stacked`/`waffle` nas 4 malhas demo).

### 8.2 Pontos de Atenção & Roadmap Sugerido para o Antigravity
1. **Refatoração Modular de `src/App.tsx` (Alta Prioridade de Manutenibilidade)**:
   - `src/App.tsx` atualmente concentra ~9.969 linhas (estado CAD, sincronização remota, webcam, máquina GRBL, auth, modais e layout). Extrair contextos/hooks dedicados (`useCadProjectState`, `useGrblMachine`, `useRemoteStationSync`, `useWebcamRelay`, `useAuthSaas`) reduzirá drasticamente acoplamento, re-renders e risco de regressões.
2. **Escalabilidade Multi-Réplica & Persistência de Dados**:
   - **Live Relay SSE (`server.ts`)**: hoje o mapa `userLiveFeeds` e as inscrições de **Web Push** ficam em memória RAM do processo Node. Se escalar para múltiplas réplicas no Cloud Run, migrar o estado efêmero do relay para **Redis (Memorystore/Upstash)** e persistir inscrições Web Push no banco de dados.
   - **Chaves VAPID fixas**: configurar `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` nas variáveis de ambiente de produção para que as inscrições push dos iPhones não invalidem após reinício do servidor.
   - **Migração Opcional de Banco (PostgreSQL / Cloud SQL)**: caso o usuário decida expandir para SaaS comercial de grande escala ou consultas relacionais complexas (faturamento, analytics multi-tenant, histórico completo de produção), o terreno já está mapeado em `firebase-blueprint.json` para migração limpa para PostgreSQL (ex.: Drizzle ORM) mantendo Firebase Auth.
3. **Suite Automatizada de Testes (Vitest + Playwright)**:
   - Formalizar em scripts de CI os testes unitários dos motores (`modelsGenerator`, `boxGenerator`, `validator`, `cadParsers`, `remoteStationMerge`, `liveRelay`) e testes E2E de fumaça (importação DXF/SVG, validação pré-corte, troca de módulos, modo iPhone).
4. **Contratos Permanentes a Preservar**:
   - Sempre consultar `/docs/REFERENCE_REPOSITORIES.md` ao evoluir recursos CAM/GRBL/LightBurn.
   - Sempre manter a **Regra de Ouro dos Encaixes** (nenhum rasgo menor que a espessura programada da madeira; folga leve positiva calibrada por material/kerf) e validar toda alteração em `firestore.rules` contra `/security_spec.md`.
   - Nunca expor `GEMINI_API_KEY` no frontend; manter chamadas IA exclusivamente via rotas `/api/ai/*` no `server.ts`.
