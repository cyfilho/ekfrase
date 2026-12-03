# Especificação Arquitetural e Diretrizes de Resiliência — Suíte Ekfrase

> **Destinatário:** Claude (Agente de Desenvolvimento)  
> **Escopo:** Diretrizes obrigatórias de arquitetura, UX, dados, rede, IA de borda e fallback simbólico para toda a suíte de aplicativos **Ekfrase**.  
> **Base Conceitual:** *A Arquitetura da Resiliência em uma Sociedade Pós-IA Pública: Tecno-Feudalismo e o Design de Ecossistemas Digitais de Contingência*.

---

## 1. Missão e Postura Arquitetural

A suíte **Ekfrase** deve ser projetada para operar com **autonomia total** em cenários de escassez de conectividade, bloqueio de APIs corporativas, censura de infraestrutura ou privação de IA em nuvem (cenário pós-IA pública / tecno-feudalismo).

Todo código, esquema de dados, fluxo de interface e escolha de dependência na suíte Ekfrase deve obedecer às **5 Invariantes Inegociáveis**:

1. **Zero Dependência de Nuvem (No Cloud-First):** Nenhum recurso essencial pode exigir servidor central, autenticação remota, API proprietária ou conexão ativa com a internet para funcionar.
2. **Sem *Kill-Switches* nem Telemetria:** Zero rastreamento comportamental, zero validação de licença online e zero *vendor lock-in*. O aplicativo deve continuar operando indefinidamente mesmo que todos os servidores originais deixem de existir.
3. **Soberania Radical dos Dados:** O dispositivo local do usuário é sempre a fonte primária e definitiva da verdade (*Source of Truth*), nunca um mero cache.
4. **Degradação Graciosa em Camadas:** A inteligência e a comunicação devem escalar para baixo de forma contínua conforme restrições de rede, bateria ou RAM (Nuvem/Mesh $\rightarrow$ Sneakernet física; SLM Quantizado $\rightarrow$ Sistema Especialista Simbólico).
5. **Preservação da Agência Cognitiva:** O software existe para amplificar o raciocínio crítico humano, jamais para substituí-lo de forma opaca.

---

## 2. Diretrizes de UX e Design Cognitivo (Combate à "Superestupidez")

A pesquisa alerta que o *offloading cognitivo* excessivo gera atrofia analítica e vulnerabilidade à manipulação algorítmica. Ao projetar interfaces e fluxos na suíte Ekfrase, o Claude **deve**:

- **Implementar Fricção Cognitiva Estratégica:** Em decisões críticas, sínteses complexas ou ações automatizadas, inserir pontos de parada reflexivos (*reflective checkpoints*) que exijam confirmação consciente e revisão humana antes da execução ou aceitação final.
- **Exigir Transparência Epistêmica:** Sempre exibir a origem da informação (arquivo ZIM local, nota de um par, inferência de SLM local ou regra determinística do sistema especialista). Nunca apresentar respostas de IA como verdades opacas.
- **Evitar Padrões de Captura de Atenção:** Proibir *dark patterns*, feeds algorítmicos viciantes, notificações manipulativas ou métricas voltadas à retenção passiva.
- **Manter o Julgamento Executivo com o Usuário:** Qualquer assistência algorítmica na suíte Ekfrase deve atuar como ferramenta de escrutínio, comparação de hipóteses e apoio à decisão — mantendo a agência moral e analítica sob responsabilidade explícita do usuário.
- **Registrar Decisões Auditáveis:** Sempre que o aplicativo auxiliar em decisões técnicas ou estruturais, gerar registros legíveis e versionados no estilo de **ADRs (Architecture Decision Records)** ou logs heurísticos explícitos.

---

## 3. Persistência Local-First e Sincronização via CRDTs

A suíte Ekfrase deve abandonar arquiteturas *server-authoritative* tradicionais (ex.: cliente dependente de API REST/GraphQL ligada a um servidor central).

### 3.1 Requisitos Técnicos de Dados
- **Motor Local Primário:** Todas as operações de leitura e escrita ocorrem diretamente no armazenamento local (latência zero na UI), com criptografia ponta a ponta (E2EE) nativa.
- **Sincronização Livre de Conflitos (CRDTs):** Implementar sincronização determinística e assíncrona entre pares usando CRDTs:
  - **Automerge:** Preferencial quando o aplicativo precisar de histórico imutável estruturado em **DAG (Grafo Direcionado Acíclico)** endereçado por hash (modelo análogo ao Git), garantindo auditoria, atribuição de autoria e "viagem no tempo" à prova de supressão.
  - **Yjs:** Preferencial para edição colaborativa de alta frequência de texto/estruturas ricas, aproveitando vetores de relógios lógicos e indexação fracionária.
  - **Consultas Estruturadas Locais:** Quando houver necessidade de banco relacional embarcado, utilizar **SQLite** ou **PGLite**, acoplados a mecanismos puramente P2P (ex.: **LiveStore** ou replicação de deltas CRDT via WebRTC/Reticulum).
- **Restrição Explícita:** Evitar depender de soluções híbridas que funilam a autoridade de volta a um banco PostgreSQL centralizado na nuvem (como PowerSync ou ElectricSQL em modo *server-authoritative*) como único caminho de sincronização. Se usadas para interoperabilidade legada, devem ser estritamente opcionais.

### 3.2 Propriedades Obrigatórias de Sincronização
| Dimensão | Requisito para a Suíte Ekfrase |
| :--- | :--- |
| **Resolução de Conflitos** | Fusão determinística automática sem perda silenciosa de edições (nunca depender de *Last-Write-Wins* arbitrado por servidor). |
| **Histórico** | Preservação local do histórico de mutações para auditoria e recuperação. |
| **Topologia** | Grafo P2P conectado; dispositivos adjacentes formam a "nuvem" comunitária dinamicamente. |

---

## 4. Conectividade Agnóstica, Malha Criptográfica e Sneakernet

A camada de rede da suíte Ekfrase deve ser **totalmente desacoplada da pilha TCP/IP comercial** e tolerante a atrasos extremos (*Delay-Tolerant Networking* — DTN).

### 4.1 Camada de Transporte e Mensageria (Reticulum & LXMF)
Projetar uma abstração de transporte (`TransportAdapter`) compatível com:
- **Reticulum Network Stack (RNS):**
  - Endereçamento baseado em identidade criptográfica (chaves **Curve25519 de 512 bits** e hashes de destino de **16 bytes**), sem depender de endereços IPv4/IPv6 ou DNS centralizados.
  - A chave pública atua simultaneamente como endereço de roteamento e base de encriptação intrínseca.
  - **Agnosticismo de Meio:** Capacidade de trafegar os mesmos pacotes cifrados via Wi-Fi local/comunitário, Bluetooth, USB/serial e enlaces de rádio **LoRa** de baixa largura de banda (ex.: pontes com hardware de baixo custo como **Heltec V3 / ESP32-S3 + SX1262**).
- **LXMF (Lightweight Extensible Message Format):**
  - Adotar formato de mensagens assíncronas tolerante a desconexões de dias ou semanas, com propagação oportunista por nós intermediários e preservação estrita da privacidade do remetente.

### 4.2 Suporte Nativo a *Sneakernet* (Modelo "El Paquete Semanal")
Toda aplicação da suíte Ekfrase deve operar com fluidez em redes humanas baseadas em mídia física (pendrives USB, cartões microSD, HDs externos):
- **Exportação/Importação de Pacotes Delta:** Permitir exportar e importar pacotes assinados criptograficamente contendo atualizações de CRDTs, mensagens LXMF em fila, bases de conhecimento e módulos de software.
- **Curadoria Estruturada:** Suportar diretórios hierárquicos padronizados e metadados de catalogação (inspirados nas categorias estruturadas do *El Paquete*), facilitando a distribuição comunitária offline sem internet.
- **Onboarding 100% Offline:** Um novo usuário deve conseguir instalar o app, gerar sua identidade criptográfica e ingerir um pacote inicial inteiramente a partir de armazenamento removível.

---

## 5. Encapsulamento e Busca de Conhecimento Offline (Formato ZIM)

Para garantir autonomia informacional sem motores de busca corporativos, a suíte Ekfrase deve integrar suporte nativo ao ecossistema **openZIM**.

- **Leitor e Indexador ZIM Embutido:** Integrar bindings ou serviços baseados em **`libzim`** (ecossistema Kiwix / `zim-tools`) para leitura direta de arquivos `.zim` compactados (ex.: Wikipédia, StackOverflow, manuais médicos, técnicos e agronômicos empacotados via Browsertrix/Zimit).
- **Montagem Dinâmica de Mídias:** Permitir que o usuário aponte para arquivos `.zim` armazenados em cartões microSD ou unidades USB externas sem exigir cópia duplicada para a memória interna.
- **Busca Full-Text Offline:** Expor busca textual ultrarrápida sobre os índices embarcados no `.zim`, com zero tráfego de rede.
- **Integração com RAG Local:** Permitir que os módulos de IA local (Seção 6) consultem trechos recuperados dos arquivos `.zim` como fonte verificável de contexto, citando o artigo exato ao usuário.

---

## 6. Inteligência em Camadas: Edge AI + Fallback Simbólico

A inteligência da suíte Ekfrase deve seguir uma arquitetura híbrida de **dois níveis**, selecionada automaticamente (ou manualmente pelo usuário) conforme a disponibilidade de hardware, RAM, temperatura e bateria.

### 6.1 Nível 1 — Inteligência de Borda (SLMs Quantizados)
Para dispositivos com capacidade intermediária (smartphones modernos, notebooks legados, Raspberry Pi 5 fora da rede):
- **Runtimes Suportados:** Arquitetar uma interface unificada de inferência local compatível com **`llama.cpp`** (modelos GGUF) e **`MLC-LLM`**.
- **Quantização Agressiva:** Priorizar suporte a modelos pequenos (SLMs) com pesos quantizados em baixa precisão (**`Q4_K_M`**, **`Q5`**, ou arquiteturas **BitNet** de $\le 4$ bits por parâmetro) para minimizar o consumo de RAM mantendo qualidade útil.
- **Aceleração Heterogênea e Gestão Térmica:** Delegar execução para aceleradores locais quando disponíveis (**NNAPI** no Android, **Core ML** na Apple, NPUs/GPUs embarcadas), aplicando limites configuráveis de threads e contexto para evitar drenagem excessiva de bateria e *thermal throttling*.
- **Isolamento Total:** Execução 100% offline, sem credenciais de API, sem vazamento de prompts e com modelos distribuíveis via *sneakernet*.

### 6.2 Nível 2 — Fallback Determinístico (Lógica Simbólica e Sistemas Especialistas)
Para hardware severamente restrito (pouca RAM, ausência de NPU/GPU) **ou** tarefas críticas que exigem previsibilidade absoluta e zero alucinação (triagem, diagnósticos técnicos, checklists de engenharia, otimização de recursos):
- **Separação Estrita:** Manter uma **Base de Conhecimento explícita** (arquivos legíveis por humanos, versionáveis via CRDT e distribuíveis em pacotes) separada do **Motor de Inferência**.
- **Regras Transparentes (`SE ... ENTÃO ...`):** Toda conclusão do motor deve ser capaz de exibir a árvore exata de regras disparadas ("Por que o sistema recomendou isso?").
- **Classificadores de Árvore de Decisão (Algoritmo J48):** Suportar modelos leves baseados em árvores de decisão treináveis ou executáveis localmente em CPU comum, selecionando atributos críticos por meio do **Ganho de Informação** (*Information Gain*):

$$IG(D, A) = H(D) - \sum_{v \in Values(A)} \frac{|D_v|}{|D|} H(D_v)$$

Onde $H(D)$ representa a entropia do conjunto de dados $D$ e $D_v$ o subconjunto correspondente ao valor $v$ do atributo $A$.

- **Subsistemas de Lógica Fuzzy (Defuzzificação):** Incorporar suporte a variáveis nebulosas para converter observações ambientais ou humanas subjetivas (ex.: "pressão baixa/média/alta", "sintoma leve/moderado") em limiares contínuos e acionáveis sem necessidade de redes neurais profundas.

---

## 7. Arquitetura Modular Recomendada para a Suíte Ekfrase

Para evitar duplicação de esforço entre os aplicativos da suíte, o Claude deve estruturar o projeto em torno de um núcleo compartilhado (**`ekfrase-core`**) consumido por módulos/apps especializados:

```text
ekfrase-suite/
├── packages/
│   ├── ekfrase-identity/      # Chaves Curve25519, assinatura, E2EE, identidade RNS
│   ├── ekfrase-sync/          # Camada CRDT (Automerge/Yjs), histórico DAG, merge determinístico
│   ├── ekfrase-transport/     # Adaptadores: Reticulum/LXMF, WebRTC local, USB/Sneakernet bundles
│   ├── ekfrase-zim/           # Interface libzim, montagem microSD/USB, busca full-text offline
│   ├── ekfrase-ai-edge/       # Abstração llama.cpp / MLC-LLM, detecção de RAM/NPU/bateria
│   ├── ekfrase-symbolic/      # Motor de regras IF/THEN, árvores J48, motor Fuzzy e logs ADR
│   └── ekfrase-ui-kit/        # Componentes com fricção cognitiva, badges de proveniência e auditoria
└── apps/
    └── [aplicativos da suíte] # Cada app consome apenas os módulos do core necessários
```

### Regras de Acoplamento
- Nenhum app dentro de `apps/` deve fazer chamadas `fetch()` para servidores externos como requisito funcional.
- Toda troca de dados entre apps da suíte Ekfrase deve reutilizar a mesma identidade criptográfica (`ekfrase-identity`) e o mesmo formato de pacote offline (`ekfrase-transport`).
- O roteador de inteligência deve implementar fallback automático: `SLM Local (se RAM/bateria OK)` $\rightarrow$ `Motor Simbólico/ZIM (sempre disponível)`.

---

## 8. Checklist de Conformidade (Definition of Done para o Claude)

Antes de considerar qualquer funcionalidade ou aplicativo da suíte Ekfrase pronto, validar rigorosamente os critérios abaixo:

- [ ] **Teste do Modo Avião Absoluto:** O app instala, cria conta/identidade, opera todas as funções principais e persiste dados com Wi-Fi, dados móveis e Bluetooth desligados?
- [ ] **Teste do Pen Drive (*El Paquete*):** É possível exportar o estado/conteúdo de um dispositivo A para um arquivo físico e sincronizá-lo sem conflitos no dispositivo B (que também sofreu edições concorrentes offline)?
- [ ] **Teste de Banda Estreita / Alta Latência:** Os payloads de mensageria e sincronização suportam compactação e entrega assíncrona compatíveis com enlaces restritos (LXMF/LoRa)?
- [ ] **Teste de Conhecimento Estático:** O app consegue montar e pesquisar um arquivo `.zim` externo sem acesso à internet?
- [ ] **Teste de Hardware Restrito (Fallback):** Ao simular RAM insuficiente para o SLM quantizado, o sistema degrada graciosamente para o motor simbólico (regras/J48/Fuzzy) e busca ZIM sem travar?
- [ ] **Teste de Fricção Cognitiva e Auditoria:** O usuário consegue inspecionar *de onde veio* cada resposta/recomendação e confirmar decisões críticas sem delegação cega?
- [ ] **Auditoria de Dependências:** Foi verificado que nenhuma biblioteca externa embute telemetria, chamadas de *phone-home* ou dependência de CDN online em tempo de execução?