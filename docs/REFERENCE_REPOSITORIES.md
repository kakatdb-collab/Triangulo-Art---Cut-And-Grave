# Cut And Grave — Matriz Permanente de Engenharia & Referências (11 Repositórios + Hardware)

Este documento registra a base técnica permanente que norteia o desenvolvimento atual e todas as evoluções futuras do **Cut And Grave**.

## 1. Hardware de Referência Principal
- **Máquina**: TwoTrees TTC 450 Pro (`460 × 460 × 80 mm`, ESP32 GRBL, USB Serial `115200 baud`, eixo Z motorizado T8, Wi-Fi 2.4 GHz, MicroSD offline).
- **Módulo Laser**: TwoTrees TC20 20W óptico (`450 nm`, ponto comprimido `0,08 mm`, foco fixo `8 mm`, bico de Air Assist integrado).
- **Regras GRBL Críticas**: `$32=1` (Laser Mode), `$30=1000` (S-max PWM), `M4` (potência dinâmica proporcional à velocidade), desligamento automático em `G0`, `M8`/`M9` (Air Assist), Z-Step negativo por passe em chapas espessas.

## 2. Matriz Permanente dos 11 Repositórios GitHub + LightBurn
1. **LightBurn**: Cuts/Layers por cor (Modo, Velocidade, Potência, Passes, Z-Step, Air Assist), Origem 3×3 (Absoluta / Posição Atual), Frame, Move/Jog X/Y/Z, Console.
2. **Andys-3D-World/cnc-craft**: Fluxo unificado Design→CAM→Controle, Calculadora de Custo de Produção, multi-controladora (GRBL/grblHAL/FluidNC/Marlin/Ruida).
3. **rebisway/openpostpro**: Pós-processadores configuráveis por dialeto + compensação direcional de kerf (interno em furos, externo em contornos).
4. **pr0m1th3as/OpenCAMStudio & chipload/chipload**: Contour Chaining (fechamento de loops DXF/SVG), Hole Nesting (corte interno antes do externo), prévia em corte transversal de espessura × kerf.
5. **arkypita/LaserGRBL**: Pipeline Imagem→Vetor e Dithering Floyd-Steinberg, `M4` dinâmico, banco de materiais, Tradutor de Alarmes/Erros GRBL em português.
6. **ismael-figueiredo/cnc-simulator**: Simulador animado de percurso G-Code (cabeçote virtual, `G0` vs `G1`, timeline, detecção de colisão / soft limits).
7. **grbl/grbl**: Conformidade total com GRBL v1.1+ (`?`, `!`, `~`, `0x18`, `$32=1`, `M4`, cálculo realista de tempo com aceleração `$120/$121`).
8. **Sienci-Labs/gsender**: Wizards de calibração (Pente de Kerf + Grade Potência×Velocidade) e Modo Leve (Lightweight Mode).
9. **cncjs/cncjs**: Arquitetura web modular por painéis (DRO X/Y/Z, Console, Camadas, Macros).
10. **winder/Universal-G-Code-Sender**: Linter pré-corte de G-Code (valida `G21`, `G90`, `M5`, `$30`, limites da mesa).
11. **terjeio/ioSender**: Suporte grblHAL e macros de cabeçalho/rodapé (Air Assist, Homing `$H`, mira `M3 S15`, Frame).
