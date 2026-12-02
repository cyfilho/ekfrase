<!-- SPDX-License-Identifier: MPL-2.0 -->

# Revisão de segurança do Writer OS e do Gravador (W4, 25/11/2026)

Revisão só de leitura do código (nada foi rodado). Os números de linha valem para o código de 25/11/2026.
Escopo: `sistema/writer-os/imagem` (serviços root, systemd, polkit, udev, udisks2, sysctl, logind, nftables, pam,
GRUB, ganchos, montagem), `sistema/writer-os/casca/src`, `packages/atualizacoes`, `sistema/writer-os/gravador/src`
e os workflows `espelho/.github/workflows/writer-os*.yml`, `writer-computador.yml` e `.github/workflows/writer-os.yml`.

## Em palavras simples

- O Writer OS está bem trancado por fora: não há terminal, `sudo`, `su`, `pkexec` nem programa SUID; o GRUB não deixa
  mudar a linha do kernel; a janela do Writer não navega, não abre página da internet e só fala com o servidor escolhido.
- As atualizações estão bem amarradas: o serviço root confere de novo o lacre (minisign) e o SHA-256 de cada arquivo
  **depois** de copiá-lo para a partição de boot, então trocar o arquivo baixado no meio do caminho não adianta.
- O ponto mais importante a consertar: quando a partição de dados é **ext4** (discos de 1 TB ou mais), um programa
  rodando como o usuário `writer` pode deixar um "atalho" (link simbólico) na partição de dados e, no boot seguinte, o
  serviço root `ekfrase-dados` entrega a ele a posse de qualquer arquivo do sistema. Com isso dá para virar root.
- Parecido, mas menor: o serviço de diagnóstico (root) lê arquivos de uma pasta que o `writer` controla e copia o que
  leu para o pendrive, em claro. Um atalho ali faz o root copiar qualquer arquivo, até o disco interno do computador.
- Os dois exigem que alguém já esteja rodando um programa como `writer` (hoje não achamos como isso acontece). O conserto
  é curto: montar essas pastas com `nosymfollow` (o Linux passa a ignorar atalhos nelas) e conferir antes de mexer.
- Na publicação (GitHub Actions), a chave secreta do lacre aparece no mesmo passo a passo que instala centenas de
  pacotes do npm. Vale isolar a assinatura num job separado e protegido.

## O que já foi corrigido (W4, parte 2, 25/11/2026; ramo `writer-fase-4`)

- **Nº 1 (Alta): corrigido.** `ekfrase-dados.sh`: `/dados` e `/run/ekfrase/ram` montam com `nosymfollow`; o teste de
  gravação é por `mktemp`; "Ekfrase Writer" que é link (ou não é pasta) deixa a partição de fora (`sem-dados nao-grava`);
  `chown -h`; o `sistema.json` só se é arquivo e não é link. No QEMU: `teste_link_ext4` (a EKFRASE-DADOS ext4 com o
  link plantado: `nao-grava` e o `ekfrase-atualizar.sh` continua do root) e, no teste completo, `nosymfollow` nas
  opções de `/dados`.
- **Nº 2 (Média): corrigido, de outro jeito.** A tmpfs por cima de `/run/ekfrase/sessao` quebraria o Num Lock (o
  `ekfrase-numlock.path` vigia a pasta antes da montagem e não veria o `pronta`). No lugar: o `ekfrase-diagnostico.sh`
  lê o que a sessão escreveu só por `da_sessao` (perl: `O_NOFOLLOW | O_NONBLOCK`, só arquivo comum, até 64 KB, `timeout 5`)
  e o serviço ganhou `ProtectSystem=strict`, `ReadWritePaths=-/dados /run/ekfrase`, `ProtectHome`, `PrivateTmp` e
  `NoNewPrivileges`. No QEMU: `diagnostico renderer auto|pixman` (o arquivo de verdade continua sendo lido).
- **Nº 3 (Média): corrigido.** `espelho/.github/workflows/writer-os.yml`: o job `imagem` não vê a chave; o job novo
  `assinar` (environment `assinatura`) baixa o artefato, confere o `.sha256`, assina a imagem e o manifesto e sobe só os
  `.minisig` (`writer-os-lacres`); os jobs `release` dos dois workflows rodam no environment `assinatura`. O privado
  (`.github/workflows/writer-os.yml`) não assina mais. No GitHub do público: o environment `assinatura` só para as tags
  `writer-os-v*` e `writer-v*`, com o segredo lá e o de repositório apagado (ver o `COMECAR.md` para o estado disso).
- **Nº 4 (Baixa): fechado pelo `nosymfollow` do nº 1** (os caminhos sob `/dados` e `/run/ekfrase/ram`); os reforços
  sugeridos (`realpath`, `cp -P`) ficam para depois.
- Do 5 ao 11: ainda abertos.

## Tabela-resumo

| Nº | Gravidade | Onde | Problema |
|---|---|---|---|
| 1 | Alta | `imagem/raiz/usr/lib/ekfrase/ekfrase-dados.sh:112,116-117` | Root segue link simbólico na partição de dados ext4: `chown` dá ao `writer` qualquer arquivo do sistema (vira root no boot seguinte); `touch` cria arquivo vazio em qualquer lugar |
| 2 | Média | `imagem/raiz/usr/lib/ekfrase/ekfrase-diagnostico.sh:100-102,122` (+ `ekfrase-diagnostico.service:12`) | Root lê `/run/ekfrase/sessao/{renderer,quedas}` (pasta do `writer`) seguindo links e grava em claro no pendrive: lê qualquer arquivo ou disco, inclusive o interno |
| 3 | Média | `espelho/.github/workflows/writer-os.yml:38-40,56-59,77-99`; `.github/workflows/writer-os.yml:8-9,69-79` | A chave do lacre vive no mesmo job que roda `npm ci` e Docker `--privileged`; segredo de repositório, sem *environment*; o privado assina com a chave de produção qualquer branch |
| 4 | Baixa | `ekfrase-instalar.sh:353-365`; `ekfrase-atualizar.sh:196-201`; `ekfrase-dados.sh:44` | Outros caminhos sob `/dados` e `/run/ekfrase/ram` seguidos como root (cópia para o disco interno; só o último nome é conferido) |
| 5 | Baixa | `gravador/src/nucleo/trabalhador.ts:47,72`; `gravador/src/elevar.ts:98,127-128` | O processo elevado aceita `simulado` mesmo no pacote e lê a tarefa e o script de pastas que o usuário comum troca |
| 6 | Baixa | `imagem/raiz/etc/udisks2/mount_options.conf:3-4` | Sem `allow=`: quem chama o udisks pode pedir `exec` e anular o `noexec` dos pendrives |
| 7 | Baixa | `gravador/src/nucleo/origem.ts:129-133,158-162` | O lacre da imagem não confere o comentário de confiança (app e versão): imagem antiga assinada passa como "da Ekfrase" |
| 8 | Baixa | `casca/src/writer/os.ts:505-512,569-570` | Com os textos trancados, o feedback é selado com o `selo.pub` do disco, que quem tem o pendrive pode trocar |
| 9 | Informativa | `imagem/montar.sh:95-101`, `grub.cfg.modelo` | Secure Boot cobre só shim, GRUB e kernel; `grub.cfg`, initrd, squashfs e a casca não são conferidos no boot (quem tem o pendrive na mão pode trocá-los) |
| 10 | Informativa | `imagem/raiz/etc/polkit-1/rules.d/50-ekfrase.rules:30` | `drive.connection_bus` não é um detalhe que o udisks2 manda (a confirmar); disco USB que o udisks não chama de removível fica negado (falha fechada) |
| 11 | Informativa | vários (ver a seção) | Electron sem fusíveis; ações por versão maior e `debian:trixie` sem digest; NTP sem autenticação; servidor `http://` aceito; diagnóstico em claro com IPs e nomes de servidor |

---

## 1. Alta: o `ekfrase-dados.sh` (root) segue links na partição de dados ext4

**O que é.** O `ekfrase-dados.service` roda como root a cada boot e, depois de montar a EKFRASE-DADOS em `/dados`
(pasta do `writer`, modo 0700), faz:

- `ekfrase-dados.sh:112` — `touch "$DADOS/.ekfrase-grava" && rm -f "$DADOS/.ekfrase-grava"`;
- `ekfrase-dados.sh:116` — `mkdir -p "$DADOS/Ekfrase Writer"`;
- `ekfrase-dados.sh:117` — `chown $WRITER:$WRITER "$DADOS/Ekfrase Writer"` (só quando não é exFAT, ou seja, ext4).

No exFAT não existe link simbólico, então nada acontece. Mas a partição é **ext4 em discos de 1 TB ou mais**
(`ekfrase-dados.sh:81`, `gravador/src/nucleo/ambientes.ts:190`), e no ext4 o `writer` (dono de `/dados`) pode criar
links. O `chown` sem `-h` e o `touch` seguem o link; `/dados` não é pasta com *sticky bit*, então o
`fs.protected_symlinks` não protege. O script tem só `set -u` (sem `-e`): o `mkdir -p` falha quando o nome aponta para
um arquivo, e o `chown` roda do mesmo jeito.

**Como alguém exploraria.** Atacante: um programa que já roda como `writer` (um primeiro defeito na casca, por exemplo)
**ou** quem tem o HD externo na mão e um Linux qualquer.

1. `ln -s /usr/lib/ekfrase/ekfrase-atualizar.sh "/dados/Ekfrase Writer"` (depois de tirar a pasta de verdade).
2. Reinicia. O root faz `chown 1000:1000` no `ekfrase-atualizar.sh` (o `/` é overlay em RAM: a cópia sobe e fica do
   `writer`, modo 0755, que o dono pode gravar).
3. O `writer` reescreve o script e manda `estado` para `/run/ekfrase/atualizar.sock`: o systemd roda o script novo
   como root. Shell de root, contra o §7 ("não há como obter um shell de root"). Funciona igual com
   `/etc/polkit-1/rules.d/50-ekfrase.rules` (polkit liberando tudo).
   O `touch` (linha 112) dá outra primitiva: criar arquivo vazio em qualquer caminho (por exemplo `/etc/ekfrase/teste`).

**Correção sugerida.** Duas camadas: o kernel recusa links em `/dados` (`nosymfollow`, Linux ≥ 5.10 e util-linux ≥
2.38; a trixie tem 6.12 e 2.41) e o script confere antes de mexer.

`ekfrase-dados.sh`, linha 44 (a memória também é do `writer`):

```bash
mountpoint -q "$RUN/ram" || mount -t tmpfs -o size=256M,mode=0700,uid=$WRITER,gid=$WRITER,nosuid,nodev,noexec,nosymfollow tmpfs "$RUN/ram"
```

Linhas 101 e 105:

```bash
    mount -t exfat -o uid=$WRITER,gid=$WRITER,fmask=0077,dmask=0077,noexec,nosuid,nodev,noatime,nosymfollow "$PARTE" "$DADOS" || relatar sem-dados nao-monta
```

```bash
    mount -t ext4 -o noexec,nosuid,nodev,noatime,nosymfollow "$PARTE" "$DADOS" || relatar sem-dados nao-monta
```

Linhas 112 a 117 (no lugar do `touch` e do `mkdir`/`chown`):

```bash
GRAVA=$(mktemp -p "$DADOS" .ekfrase-grava.XXXXXX 2>/dev/null) && rm -f -- "$GRAVA" || {
  umount "$DADOS" || true
  relatar sem-dados nao-grava
}
PASTA_APP="$DADOS/Ekfrase Writer"
if [ -L "$PASTA_APP" ] || { [ -e "$PASTA_APP" ] && [ ! -d "$PASTA_APP" ]; }; then
  echo "ekfrase-dados: '$PASTA_APP' não é uma pasta de verdade (link?): a partição fica de fora"
  umount "$DADOS" || true
  relatar sem-dados nao-grava
fi
mkdir -p -- "$PASTA_APP"
[ "$TIPO_FS" = exfat ] || chown -h "$WRITER:$WRITER" -- "$PASTA_APP"
```

Linha 121 (o `sistema.json`, só leitura, mas um link para um dispositivo travaria o `grep`):

```bash
if [ -f "$SJ" ] && [ ! -L "$SJ" ]; then
```

Teste a acrescentar no QEMU: com a partição ext4, criar o link e conferir que o boot seguinte dá `sem-dados
nao-grava` e que `stat -c %U /usr/lib/ekfrase/ekfrase-atualizar.sh` continua `root`. Conferir também que a casca e o
`ekfrase-atualizar.sh` funcionam com `nosymfollow` (nenhum dos dois usa link em `/dados`).

## 2. Média: o diagnóstico (root) lê o que o `writer` aponta em `/run/ekfrase/sessao`

**O que é.** `ekfrase-diagnostico.service:12` cria `/run/ekfrase/sessao` e dá a pasta ao `writer` (0755, dono 1000).
O `ekfrase-diagnostico.sh` roda como root, **sem nenhuma trava do systemd**, e:

- linha 100: `cat "$SESSAO/renderer"`;
- linha 102: `cat "$SESSAO/quedas"`;
- linha 122: `wc -l < "$SESSAO/quedas"` (a cada 5 s);
- o que leu vai, pelo filtro de redes (que só troca SSID e MAC), para `/dados/Ekfrase Writer/.diagnostico/…/resumo.txt`,
  que o `writer` lê.

`/run` é tmpfs: aceita link simbólico, então aqui **não precisa** de ext4. Sem *sticky bit*, o `protected_symlinks`
não ajuda.

**Como alguém exploraria.** Atacante: um programa que já roda como `writer`.
`ln -sf /dev/nvme0n1p3 /run/ekfrase/sessao/quedas` (ou `/etc/NetworkManager/system-connections/…`, ou qualquer arquivo
só do root). Na próxima "foto" (a cada 10 min, ou quando o Cage cai) o root copia o conteúdo para o pendrive, em claro.
Isso fura a promessa do §7 de que o disco interno nunca é lido (dá para ler a partição do Windows sem BitLocker até a
partição de dados encher). Um FIFO no lugar do arquivo trava o diagnóstico para sempre (o `cat` espera).

O `ekfrase-numlock`, que também grava ali como root, está protegido: `ProtectSystem=strict` e
`ReadWritePaths=/run/ekfrase/sessao` (`ekfrase-numlock.service:13,17`) não deixam o link levar a escrita para fora.

**Correção sugerida.** `ekfrase-diagnostico.service`, linha 12 (uma tmpfs só da sessão, sem seguir links; e um disco
de outro sistema de arquivos também impede *hardlink*):

```ini
ExecStartPre=/bin/sh -c 'mkdir -p /run/ekfrase/sessao && { mountpoint -q /run/ekfrase/sessao || mount -t tmpfs -o size=1M,mode=0755,uid=1000,gid=1000,nosuid,nodev,noexec,nosymfollow tmpfs /run/ekfrase/sessao; }'
```

`ekfrase-diagnostico.sh` (limite de tamanho e de tempo em toda leitura de arquivo do `writer`):

```bash
# o que a sessão (o writer) escreveu: no máximo 64 KB e 5 s (um FIFO no lugar do arquivo não trava o diagnóstico)
da_sessao() { timeout 5 head -c 65536 -- "$SESSAO/$1" 2>/dev/null; }
```

```bash
    echo "renderer: $(da_sessao renderer || echo '?')"
    echo "quedas do Cage (hora código segundos renderer):"
    da_sessao quedas || echo "(nenhuma)"
```

```bash
  n=$(da_sessao quedas | wc -l)
```

E, como reforço, travar o serviço (ele só precisa ler o sistema e gravar em `/dados`):

```ini
[Service]
ProtectSystem=strict
ReadWritePaths=/dados /run/ekfrase
ProtectHome=yes
PrivateTmp=yes
NoNewPrivileges=yes
```

(A confirmar no QEMU: `journalctl`, `dmesg`, `nmcli` e `systemctl --failed` continuam funcionando com essas travas.)

## 3. Média: a chave do lacre fica exposta no CI

**O que é.** A chave secreta do minisign (`EKFRASE_MINISIGN_CHAVE`) amarra tudo: o root do Writer OS confia nela para
gravar uma versão nova (`ekfrase-atualizar.sh:206-213`), e o Gravador e o Writer do computador também.

- `espelho/.github/workflows/writer-os.yml`: o job `imagem` roda `npm ci` duas vezes (linhas 38-40: os scripts de
  instalação de todas as dependências), monta a imagem num Docker `--privileged` (linhas 56-59), roda o QEMU e só
  então, **no mesmo runner**, recebe a chave (linhas 77-99). Um pacote do npm comprometido roda antes, como o mesmo
  usuário: pode deixar um processo lendo `/proc/<pid>/environ` do passo da assinatura, trocar o `minisign` no `PATH`, ou
  mudar o squashfs antes de ele ser assinado.
- A chave é segredo **do repositório**, sem *environment* protegido: qualquer workflow de qualquer branch com acesso
  de escrita lê a chave.
- `.github/workflows/writer-os.yml` (privado): `workflow_dispatch` (linhas 8-9) em **qualquer branch** assina com a
  chave de produção (linhas 69-79). Uma imagem de um ramo não revisado sai com o lacre "da Ekfrase" no artefato, e o
  Gravador ("Já tenho a imagem") a aceita sem aviso (ver também o achado 7).

O que está bem: não há `pull_request_target`; o `ci.yml` do público (que roda em PR) não usa o segredo; o nome da tag
só entra no `run:` por `$GITHUB_REF_NAME` (variável, não `${{ }}`) e é conferido com expressão antes de usar; os jobs
`release` do `writer-os.yml` (linhas 156-203) e do `writer-computador.yml` (linhas 62-101) já assinam num runner
limpo, só com o artefato.

**Como alguém exploraria.** Atacante: quem consegue publicar uma versão maliciosa de uma dependência do npm (ou de uma
ação/imagem sem versão fixa) que o CI instala. Com a chave, ele assina imagens e Gravadores que passam como oficiais;
com acesso de escrita ao público também, publica uma atualização que o root de todo pendrive grava.

**Correção sugerida.**

1. GitHub → *Settings* → *Environments* → criar `assinatura`: *Deployment branches and tags* = só a regra de tag
   `writer-os-v*` (e `writer-v*`), *Required reviewers* = o Alcy. Mover o segredo para lá e **apagar** o de repositório.
2. No `writer-os.yml` do espelho, tirar a assinatura do job `imagem` (ele só sobe o `.img.xz`, o `.sha256` e os
   arquivos da atualização) e assinar num job próprio:

```yaml
  assinar:
    needs: imagem
    runs-on: ubuntu-24.04
    environment: assinatura
    permissions:
      contents: read
    steps:
      - uses: actions/download-artifact@v4
        with:
          name: writer-os-imagem
          path: saida
      - uses: actions/checkout@v5
        with:
          path: fonte
          sparse-checkout: sistema/writer-os/imagem/minisign.pub
          sparse-checkout-cone-mode: false
      - run: sudo apt-get update -qq && sudo apt-get install -y -qq minisign
      - name: O lacre da imagem e o manifesto da atualização
        env:
          CHAVE: ${{ secrets.EKFRASE_MINISIGN_CHAVE }}
        run: |
          VERSAO="${GITHUB_REF_NAME#writer-os-v}"
          cd saida
          # (o mesmo bloco de hoje: linhas 84-97, sem o xz, que fica no job imagem)
      - uses: actions/upload-artifact@v4
        with:
          name: writer-os-assinada
          path: saida/*
          compression-level: 0
```

   e pôr `environment: assinatura` também nos jobs `release` dos dois workflows (`needs: [assinar, gravador]` no do
   Writer OS).
3. No `.github/workflows/writer-os.yml` privado: assinar com uma chave **descartável** gerada no próprio job (como a
   `teste-atualizacao.key` do `montar.sh:88-90`) e passar a pública ao `disco-virtual.ts`, ou tirar o passo das linhas
   69-79. A chave de produção não precisa existir no repositório privado.

## 4. Baixa: outros caminhos do `writer` seguidos como root

- `ekfrase-instalar.sh:353-360`: `origem="/dados/Ekfrase Writer"` (ou `/run/ekfrase/ram/Ekfrase Writer`, linha 355)
  é conferida com `[ -d ]`, que segue link; o `cd "$origem"` e o `cp -rP` copiam como root o que o link apontar para a
  EKFRASE-DADOS do disco interno, que o `writer` lê depois de instalado. Na RAM (tmpfs) não precisa de ext4.
- `ekfrase-instalar.sh:363-365`: o `[ ! -L "$sj" ]` e o `cp` são dois passos (dá para trocar o arquivo por um link entre
  eles); o `cp` sem `-P` segue o link.
- `ekfrase-atualizar.sh:196-201`: confere `! -L` só no último nome; `.atualizacao` ou `<versão>` podem ser links. A
  integridade continua garantida (o manifesto é copiado para a pasta privada antes de conferir, linhas 203-213, e cada
  arquivo é conferido pelo SHA-256 depois de gravado na partição de boot, linhas 256-266), então o efeito é só ler
  arquivos do root para dentro da `/run/live/medium` por alguns segundos, e só com tamanhos iguais aos do manifesto.

**Atacante:** um programa como `writer`. **Correção:** o `nosymfollow` do achado 1 (em `/dados` e na RAM) fecha os
três. Como reforço:

```bash
# ekfrase-atualizar.sh, logo depois da linha 196
  [ "$(realpath -e -- "$dir" 2>/dev/null)" = "$dir" ] || erro arquivos
```

```bash
# ekfrase-instalar.sh, linhas 353 e 355
  if mountpoint -q /dados && [ -d "/dados/Ekfrase Writer" ] && [ ! -L "/dados/Ekfrase Writer" ]; then
  elif [ -d "/run/ekfrase/ram/Ekfrase Writer" ] && [ ! -L "/run/ekfrase/ram/Ekfrase Writer" ]; then
```

```bash
# ekfrase-instalar.sh, linha 365
        cp -P --no-preserve=all "$sj" "$NOVO/dados/Ekfrase Writer/sistema.json" || falhar textos
```

## 5. Baixa: o processo elevado do Gravador confia demais no que vem do usuário comum

**O que é.** A janela (sem administrador) escreve `tarefa.json` numa pasta do `%TEMP%`/`/tmp` do usuário
(`elevar.ts:98`) e roda o trabalhador elevado; no Linux, roda como root uma **cópia** do `trabalhador.cjs` na mesma pasta
(`elevar.ts:127-128`, `pkexec /usr/bin/env ELECTRON_RUN_AS_NODE=1 …`). O trabalhador lê a tarefa e:

- `nucleo/trabalhador.ts:47`: `if (p.simulado) return ambienteSimulado(p.simulado)` — aceita o modo simulado mesmo no
  pacote. No simulado, o "inventário" é um JSON qualquer, com `caminho` qualquer e sem as guardas do Windows
  (`ambientes.ts:206-233`): o processo administrador grava a imagem em qualquer arquivo ou em `\\.\PhysicalDrive0`.
- linha 72: o `simulado` também desliga as conferências do `executarComputador`.

**Como alguém exploraria.** Atacante: um programa malicioso que já roda como o mesmo usuário do Windows e espera a
pessoa clicar "Sim" no UAC do Gravador; ele troca a `tarefa.json` (ou, no Linux, a cópia do script) enquanto a janela
do UAC/pkexec está aberta. A Microsoft não trata o UAC como fronteira de segurança, e o mesmo programa poderia trocar o
`.exe` descompactado em `%TEMP%\Ekfrase-Gravador`; por isso é Baixa. Mas o `simulado` aceito no pacote é uma porta
desnecessária e fácil de fechar.

**Correção sugerida.** `gravador/src/nucleo/trabalhador.ts`:

```ts
export async function rodarTrabalhador(arquivo: string, o: { permitirSimulado?: boolean } = {}): Promise<number> {
  const pedido = JSON.parse(readFileSync(arquivo, 'utf8')) as Pedido;
  rmSync(arquivo, { force: true });
  // o simulado é só dos testes: o processo elevado de um Gravador empacotado nunca grava num "disco" de arquivo
  if (pedido.simulado && !o.permitirSimulado) return 2;
```

`gravador/src/main.ts:41`: `rodarTrabalhador(process.argv[iTrabalhador + 1] ?? '', { permitirSimulado: !app.isPackaged })`;
`elevar.ts:101`: `rodarTrabalhador(tarefa, { permitirSimulado: true })` (só o caminho `semElevar`);
`src/trabalhador.ts:12` (o do Linux, pelo pkexec): sem a opção (nunca simulado). Conferir se algum teste chama
`rodarTrabalhador` com `simulado` por fora desses caminhos. No Linux, mostrar no pkexec o próprio executável (uma regra
`org.freedesktop.policykit.exec.path`) em vez de `/usr/bin/env` ajuda a pessoa a saber o que está autorizando.

## 6. Baixa: o udisks2 deixa quem chama pedir `exec`

`udisks2/mount_options.conf:3-4` só põe `defaults=noexec,nosuid,nodev`. A lista `allow` padrão do udisks2 inclui
`exec`, então um programa como `writer` pode montar um pendrive com `udisksctl mount -o exec`. A casca não pede, e quem
já roda como `writer` consegue gravar e rodar binário em `/tmp` ou `/home/writer` (overlay, sem `noexec`), então o
ganho é pequeno; mas o §7 diz "nada gravado nos pendrives roda".

**Correção sugerida** (a confirmar contra o udisks2 2.10 da trixie: as listas por sistema de arquivos, `vfat_allow` e
outras, continuam valendo):

```ini
[defaults]
defaults=noexec,nosuid,nodev,nosymfollow
allow=noexec,nosuid,nodev,nosymfollow,ro,rw,sync,dirsync,noatime,nodiratime,relatime,noload
```

## 7. Baixa: o Gravador não confere o comentário de confiança da imagem

`origem.ts:129-133` (download) e `158-162` ("Já tenho a imagem") aceitam qualquer arquivo assinado com a chave da
Ekfrase. O comentário de confiança (`Ekfrase Writer OS <versão>`, assinado junto) não é comparado com nada. Uma imagem
**antiga** (com falhas já corrigidas) ou uma imagem assinada fora de uma tag (achado 3) passa com o selo verde.
**Atacante:** quem entrega à pessoa um `.img.xz` + `.minisig` antigos ("use este, é oficial"). **Correção:**

```ts
// origem.ts, depois da linha 133 (o download)
if (r.comentario !== `Ekfrase Writer OS ${l.versao}`) {
  await rm(arquivo, { force: true });
  throw new ErroOrigem('lacre-invalido', 'comentario');
}
```

```ts
// origem.ts, no "Já tenho a imagem", no lugar da linha 161 (dentro do `if (minisig !== null)`)
const v = /^Ekfrase Writer OS (\d{1,6}\.\d{1,6}\.\d{1,6}(?:-teste\.\d{1,6})?)$/.exec(r.comentario)?.[1];
if (!v) throw new ErroOrigem('lacre-invalido', 'comentario');
comentario = r.comentario;
// devolver `versao: v` e, na tela, avisar quando ela é menor que a do Release mais novo
```

## 8. Baixa: o `selo.pub` do pendrive pode ser trocado

`os.ts:569-570`: com os textos trancados, o feedback (que leva o print da tela) é selado com o `selo.pub` lido do disco
(`os.ts:505-512`), sem conferência. O `garantirSelo` (`os.ts:515-535`) só refaz o arquivo quando a senha é dada.
**Atacante:** quem pega o pendrive duas vezes: troca o `selo.pub` pela chave dele e, depois, leva os
`feedback-*.cifrado` gravados antes de a pessoa abrir os textos. **Correção:** só confiar no `selo.pub` conferido neste
boot (até lá, o feedback espera na memória, como já acontece sem a chave):

```ts
  /** A pública do selo conferida com a privada do cofre NESTE boot (antes disso, o feedback espera na memória). */
  private publicaConferida: string | null = null;
```

Em `garantirSelo`, antes do `return privada`: `this.publicaConferida = publica;`. Em `guardarFeedback`, trocar a linha
569 por `const publica = this.publicaConferida;`. (Custo: um feedback guardado antes de dar a senha some se o
computador desligar antes; hoje ele já fica na memória quando não há `selo.pub`.)

## 9. Informativa: o pendrive não tem integridade além do Secure Boot

`montar.sh:95-101` usa o shim e o GRUB assinados do Debian: o firmware confere o shim, o shim confere o GRUB e o kernel.
Mas o `grub.cfg` (em FAT32, `montar-img.sh:44`), o initrd, o `filesystem.squashfs` (e nele a casca) não são conferidos
no boot. **Atacante:** quem fica com o pendrive por alguns minutos ("evil maid"): troca o squashfs por um que guarda a
senha digitada e devolve o pendrive. A senha abre os textos. O mesmo vale para o Writer OS instalado (a EKFRASE-BOOT é
uma ESP que o Windows, como administrador, monta). Não é defeito do código: é o limite do projeto. Caminhos possíveis no
futuro: UKI (kernel + initrd + linha do kernel num só `.efi`) assinado com uma chave MOK da Ekfrase, e o squashfs
conferido pelo initrd (dm-verity com o *root hash* dentro da UKI). Vale dizer na página de ajuda: "não empreste o
pendrive; se ele sumiu por um tempo, grave de novo com o Gravador".

## 10. Informativa: a regra do polkit procura um detalhe que talvez não exista (a confirmar)

`50-ekfrase.rules:30`: `action.lookup("drive.removable.bus") || action.lookup("drive.connection_bus")`. Pelo código do
udisks2 (`udisksdaemonutil.c`), o detalhe `drive.removable.bus` só vem quando o disco é "removível", e
`drive.connection_bus` não existe. Disco USB que o udisks não marca como removível (alguns SSDs USB) seria **negado**:
falha fechada, sem risco; mas o pendrive "onde guardar" não montaria. Conferir com um SSD USB de verdade; se for o caso,
a regra pode olhar só `drive.removable.bus`, porque a regra do udev (`90-ekfrase-so-usb.rules:4`) já esconde do udisks
tudo o que não é USB.

## 11. Informativa: miudezas

- **Electron sem fusíveis** (`casca/electron-builder.yml`, `gravador/electron-builder.yml`): `RunAsNode`,
  `EnableNodeCliInspectArguments` e `OnlyLoadAppFromAsar` estão como o padrão. No Writer OS ninguém passa argumentos à
  casca, e no computador quem pode é o próprio usuário, então o risco é baixo. O `RunAsNode` é usado de propósito (o
  `baixador.cjs` em `baixar-processo.ts:40`, o trabalhador do Gravador no Linux); trocar por `utilityProcess` deixaria
  desligar o fusível.
- **Workflows:** ações por versão maior (`actions/checkout@v5`, `setup-node@v5`, `upload-artifact@v4`,
  `download-artifact@v4`) e a imagem `debian:trixie` sem digest (`writer-os.yml:59`). São do GitHub e do Debian; fixar
  por SHA (`actions/checkout@<sha> # v5`) e `debian:trixie@sha256:…` fecha a porta de vez.
- **NTP sem autenticação** (`chrony/chrony.conf`): uma rede Wi-Fi maliciosa pode mudar a hora (só nos 3 primeiros ajustes,
  `makestep 1 3`). Não abre o lacre (ele não depende da hora); no máximo faz aceitar um certificado TLS vencido de quem já
  tem a chave dele. `ntsdumpdir` + servidores NTS fecharia.
- **Servidor `http://`** aceito no "Outro…" (`rede.ts:24-31`, `origemDe`): senha e cookie da conta andam em claro se a
  pessoa escolher um endereço `http`. Recusar `http:` fora de `localhost`, ou avisar.
- **Diagnóstico em claro** (`ekfrase-diagnostico.sh:108-110`): o filtro tira SSID e MAC, mas o journal leva IPs, o
  gateway, nomes de servidor DNS e as horas de uso (a confirmar o que o NetworkManager registra). Tirar também
  endereços IPv4 privados/públicos e `domain`/`hostname` no `ekfrase-sem-redes.pl`.
- **Apagar o disco interno** (`ekfrase-instalar.sh:401-403`): o serviço aceita `apagar-tudo` de qualquer processo do
  grupo `writer`; a confirmação (o nome digitado) é só da casca (`os.ts:270-275`). Um defeito que desse a um programa o
  papel de `writer` apagaria o Windows. É o desenho (o serviço não tem como perguntar à pessoa); fica registrado.

---

## O que foi conferido e está bem

- **Sockets root** (`ekfrase-instalar.sh:394-406`, `ekfrase-atualizar.sh:299-310`): uma linha só, com tempo (10 s),
  aceita por expressão exata (nome de disco do kernel, versão `X.Y.Z[-teste.N]`, tamanho só dígitos); nenhum valor vai
  para shell sem aspas; `Accept=yes`, socket `root:writer 0660` em `/run/ekfrase` (root, 0755); `PrivateNetwork`,
  `PrivateTmp`, `NoNewPrivileges`.
- **O `instalar`** confere de novo, como root, que o disco é interno, não é o de boot, não é removível nem só leitura,
  nada dele montado, sem *holders* (LVM/RAID/cripto), UEFI, GPT, e no `apagar-tudo` que o tamanho bate; nunca mexe numa
  partição que existe no "ao lado do Windows" (confere a tabela antes e depois, linhas 314-317); desfaz se falhar.
- **A atualização**: manifesto e lacre copiados para a pasta privada antes de conferir; minisign com a chave embutida
  na imagem; comentário de confiança exato (app + versão); `jq` confere app/versão/canal; nomes, tamanhos e SHA-256 por
  expressão; versão sempre maior; o canal estável recusa versão de teste; a chave de teste só com o marcador e o arquivo
  da imagem de teste; SHA-256 conferido no que foi gravado na partição de boot, lido de volta sem cache; o `grub.cfg`
  novo é do manifesto (com o `@HASH@` trocado só por um hash `grub.pbkdf2.*` e um PARTUUID); grubenv por `.novo` +
  troca, com `load_env` só das variáveis `ekfrase_*`.
- **Travas do sistema**: sem SUID/SGID (o build falha se sobrar), sem `su`, `login`, `getty`, `sulogin`, `pkexec`,
  `sudo`, `doas`, `apt`, `dpkg`; root com `nologin` e `passwd -l`; `getty@`, `autovt@`, `serial-getty@`, `debug-shell`,
  `rescue`, `emergency` e `ctrl-alt-del` mascarados; `NAutoVTs=0`; `kernel.sysrq=0`; Cage sem `-s` (não troca de VT);
  GRUB com entrada `--unrestricted` e superusuário com senha PBKDF2 aleatória de 48 bytes jogada fora; `panic=10`.
- **polkit**: só o `writer`, só sessão local e ativa, lista fechada; o resto é `NO` (inclusive `filesystem-mount-system`,
  `loop-setup`, `systemd1`); udev esconde do udisks todo disco fora do USB.
- **nftables**: entrada negada, só respostas, DHCP e ICMP. Nada escuta (o `chrony` com `cmdport 0`).
- **A janela da casca**: `sandbox`, `contextIsolation`, sem `nodeIntegration`, sem `webview`; `will-navigate`,
  `will-redirect`, `will-frame-navigate` (subquadros) e `setWindowOpenHandler` negam tudo; DevTools só fora do pacote;
  permissões só área de transferência e tela cheia; a sessão da página só deixa `app:`, `data:`, `blob:`; CSP sem
  `unsafe-inline` em script, `frame-src 'none'`, `object-src 'none'`, `base-uri 'none'`; `servirApp` não sai da pasta
  (`normalize` + prefixo); a API só vai à origem do servidor escolhido, sem redirecionamento, com cabeçalhos filtrados
  nos dois sentidos e o cookie preso na sessão da rede (em memória).
- **IPC**: todo canal confere `e.sender === janela.webContents` e o quadro em `app://writer/` (`main.ts:214`); o
  `armazem:chamar` só aceita os métodos da lista (`ehMetodoArmazem`); nome de banco e de pasta do espelho limpos; o
  espelho só grava e apaga caminhos relativos seguros e só o que ele escreveu.
- **Pendrives na casca** (`os.ts:368-456`): `realpath` antes de conferir que está dentro de um disco USB montado (o de
  boot fica de fora, `sistema.ts:311,454`); leitura até 64 MB; gravação só arquivo novo (`wx`, que não segue link),
  nome limpo, `fsync`. No modo OS, sem seletor de arquivos do Chromium (`Arquivos.tsx` usa a tela própria) e sem
  `will-download`. Comandos do sistema por `execFile` com lista (nada por shell).
- **Cripto**: SQLCipher 4 com a senha por `db.key` (sem montar SQL com a senha); senha só na memória enquanto aberto;
  redes Wi-Fi e o `localStorage` da página cifrados no cofre; o selo com X25519 + HKDF-SHA256 + AES-256-GCM e IV
  aleatório; minisign com Ed25519 pelo `crypto` do Node, só o formato pré-hash, com a assinatura global do comentário.
- **Atualizações da casca e do Gravador** (`packages/atualizacoes`): manifesto até 64 KB, lacre até 4 KB, nomes por
  expressão (sem barra nem ponto no começo), versão só maior, SHA-256 depois de baixar, `aindaConfere` antes de rodar o
  instalador NSIS; Releases só por `api.github.com` (TLS) e só do repositório fixo.
- **Gravador**: só disco no barramento USB aparece; o disco do sistema, do Gravador, da imagem e do temporário ficam
  travados; o processo elevado lista os discos de novo e confere caminho, tamanho, setor, série e nome; todo script
  destrutivo do Windows começa pela guarda "o disco N ainda é este USB, não é sistema nem boot"; tudo o que entra nos
  scripts do PowerShell é número validado ou texto com aspas simples dobradas; grava só dentro da faixa planejada e lê
  de volta; canal com token aleatório; o download sempre exige o lacre.

## Fora do escopo / não conferido

- O app `apps/writer` (o conteúdo que roda na página): XSS, importação de `.zip`/`.md` no núcleo. A CSP da casca limita
  muito o estrago, mas o código do app não foi lido.
- O servidor (`ekfrase.com/api`) e a conta.
- O `ekfrase-numlock.c` (só o que ele lê e grava, e as travas do serviço), o tema do Plymouth, o
  `initramfs-tools/hooks/ekfrase-video` e o `seguranca.py`.
- Falhas do kernel, do Chromium/Electron 45, do udisks2, do NetworkManager e dos sistemas de arquivos (um pendrive com
  um ext4 ou exFAT feito para travar o kernel), e o firmware do computador.
- Os scripts de teste (`tests/writer-os/qemu.py`, `tests/gravador/*`), o `scripts/montar.ts` da casca e do Gravador, e
  o `ci.yml` além do gatilho e do uso de segredos.
- O instalador NSIS (o `/S` por pessoa) e o comportamento do UAC/SmartScreen.
- Nada foi rodado: os itens marcados "a confirmar" pedem um teste no QEMU ou num pendrive de verdade.
