# SPDX-License-Identifier: MPL-2.0
"""
OS TESTES DO WRITER OS NO QEMU (PLANO §8). O CI roda (`.github/workflows/writer-os.yml`), com a
imagem de TESTE (a de entrega + o relato na serial e o agente de teste da casca).

    python3 tests/writer-os/qemu.py --imagem <ekfrase-writer-os-X-teste.img> --prints <pasta>

O pendrive de boot é um disco de 8 GB ligado como `usb-storage` (com -blockdev, para dar para tirar e
pôr de volta), ao lado de um 2º pendrive USB (FAT, rótulo OUTRO) e de um disco virtio "interno". O
roteiro lê a serial (linhas "EKFRASE …"), digita pelo QMP (send-key) e tira prints (screendump).

Com o Secure Boot LIGADO (OVMF com as chaves da Microsoft, como o notebook do Alcy, §10c):
  1. a partição de dados foi criada (e montada em /dados);
  2. o writer não tem sudo: nenhum su/sudo/pkexec/login/getty/apt/dpkg, nenhum SUID, os grupos só
     "writer", o root trancado e sem shell, e o Secure Boot ligado de verdade;
  3. o app abre: o primeiro uso (idioma → teclado → fuso, só com Enter) chega na senha nova;
  4. escrever → reiniciar (system_reset) → a senha → o texto está lá;
  e o de ARRANCAR: com o agente gravando em laço, depois de 20 gravações o pendrive sai (device_del),
  volta (device_add) e o computador reinicia: o banco abre, o integrity_check dá ok e a última
  gravação que a serial contou está lá. Mais: o OUTRO monta (usb ok) e o interno não (interno negado).
Com o Secure Boot DESLIGADO: liga e chega no primeiro uso.

AS ATUALIZAÇÕES (docs/ATUALIZACOES.md §4, U1), com o Secure Boot LIGADO: um "GitHub" local (ServidorAtualizacao) oferece
uma versão MAIOR (a mesma imagem, com o número da correção + 1), assinada com uma chave NOVA, sorteada aqui, que um aviso
de chave nova (docs/ATUALIZACOES.md §7) assinado pela chave de TESTE que a montagem sorteou (sai/teste-atualizacao.key;
só a imagem de teste parte dela) anuncia: a troca de chave de ponta a ponta, na casca e no serviço root. A máquina virtual só alcança esse servidor (rede do QEMU
com restrict=on e um guestfwd). teste_atualizar: a casca baixa, o serviço grava na cópia B, reinicia, liga pela B, a
casca confirma; reinicia de novo e continua na B. teste_voltar: a casca NÃO confirma (fw_cfg opt/ekfrase/nao-confirmar):
duas vezes pela B e, no 3º boot depois da atualização, o GRUB volta sozinho para a A, com ekfrase_falhou. E o
teste_instalar, depois de ligar pelo disco do computador, se atualiza por lá também.
"""
import argparse
import base64
import hashlib
import http.server
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time

OVMF = '/usr/share/OVMF'
SENHA = 'escrever2026'
falhas = []


def ok(cond, msg):
    print(('ok  ' if cond else 'XX  ') + msg, flush=True)
    if not cond:
        falhas.append(msg)
    return cond


class Qemu:
    def dispositivo_boot(self):
        """O disco de boot: USB (o pendrive de verdade) no setor 512; NVMe no de 4096. Em 14/11/2026 o CI mostrou que
        o OVMF do QEMU não liga NENHUM disco USB de setor 4096, nem um feito do zero pelo mkfs.vfat -S 4096 (Boot0001
        "Not Found"), e que o mesmo disco do Gravador liga por NVMe e virtio-blk (Secure Boot ligado, app abre).
        Então o defeito é do USB 4096 emulado, não do disco. EKFRASE_QEMU_BARRAMENTO=usb|nvme|virtio força um."""
        tam = f',logical_block_size={self.setor},physical_block_size={self.setor}' if self.setor != 512 else ''
        bus = os.environ.get('EKFRASE_QEMU_BARRAMENTO', 'nvme' if self.setor == 4096 else 'usb')
        # ligar pelo disco do computador (o Writer OS instalado): o pendrive continua na porta, mas em segundo
        indice = 2 if self.boot_interno else 1
        if self.pela_ordem:
            # sem bootindex em nenhum disco, o OVMF não reordena: liga pelo BootOrder da NVRAM (o que o instalador gravou)
            alvo = {'nvme': 'nvme,drive=boot,serial=ekfrase', 'virtio': 'virtio-blk-pci,drive=boot'}.get(bus, 'usb-storage,bus=xhci.0,drive=boot,id=pendrive')
            return alvo + tam
        if bus == 'nvme':
            return f'nvme,drive=boot,serial=ekfrase,bootindex={indice}' + tam
        if bus == 'virtio':
            return f'virtio-blk-pci,drive=boot,bootindex={indice}' + tam
        return f'usb-storage,bus=xhci.0,drive=boot,id=pendrive,bootindex={indice}' + tam

    def dispositivo_interno(self):
        """O disco "do computador": um virtio com uma FAT (o teste comum: o Writer OS não pode montá-lo) ou, no teste de
        instalar, um NVMe com GPT, a ESP e o NTFS do "Windows" e espaço livre (preparar_interno)."""
        if not self.interno_gpt:
            return ['-drive', f'file={self.interno},if=virtio,format=raw']
        indice = ',bootindex=1' if self.boot_interno and not self.pela_ordem else ''
        disco = ['-blockdev', f'driver=file,filename={self.interno},node-name=interno-arquivo',
                 '-blockdev', 'driver=raw,file=interno-arquivo,node-name=interno',
                 '-device', f'nvme,drive=interno,serial=computador{indice}']
        if self.linux:
            # o 2º disco (W3f): SATA, no AHCI que a q35 já tem, com um modelo que dá para digitar ("Linux Teste")
            disco += ['-blockdev', f'driver=file,filename={self.linux},node-name=linux-arquivo',
                      '-blockdev', 'driver=raw,file=linux-arquivo,node-name=linux',
                      '-device', f'ide-hd,drive=linux,bus=ide.2,model={MODELO_LINUX},serial=linux']
        return disco

    def __init__(self, imagem, pasta, secure, nome, disco_pronto=None, setor=512, gpu=False, interno_gpt=False, segundo_linux=False):
        self.pasta = pasta
        self.nome = nome
        self.secure = secure
        self.setor = setor
        self.gpu = gpu
        self.interno_gpt = interno_gpt
        self.boot_interno = False
        self.pela_ordem = False
        # as atualizações: o "GitHub" do teste (liga a rede só até ele) e se a casca NÃO confirma
        self.atualizacoes = None
        self.nao_confirmar = False
        # a VPN de empresa (W5a): o JSON do tests/writer-os/ocserv.sh (os ocserv do computador que roda o QEMU)
        self.vpn_empresa = None
        os.makedirs(pasta, exist_ok=True)
        self.trab = tempfile.mkdtemp(prefix=f'ekfrase-qemu-{nome}-')
        if disco_pronto:
            # um disco que o Gravador já gravou (tests/gravador/disco-virtual.ts)
            self.disco = disco_pronto
        else:
            self.disco = os.path.join(self.trab, 'pendrive.img')
            shutil.copyfile(imagem, self.disco)
            with open(self.disco, 'r+b') as f:
                f.truncate(8 * 1024 ** 3)
        self.outro = os.path.join(self.trab, 'outro.img')
        self.interno = os.path.join(self.trab, 'interno.img')
        subprocess.run(['mkfs.vfat', '-C', '-n', 'OUTRO', self.outro, '65536'], check=True, stdout=subprocess.DEVNULL)
        self.linux = os.path.join(self.trab, 'linux.img') if segundo_linux else None
        if self.linux:
            preparar_linux(self.linux, self.trab)
        if interno_gpt:
            preparar_interno(self.interno, self.trab)
        else:
            subprocess.run(['mkfs.vfat', '-C', '-n', 'INTERNO', self.interno, '65536'], check=True, stdout=subprocess.DEVNULL)
        self.vars = os.path.join(self.trab, 'vars.fd')
        shutil.copyfile(os.path.join(OVMF, 'OVMF_VARS_4M.ms.fd' if secure else 'OVMF_VARS_4M.fd'), self.vars)
        self.serial = os.path.join(pasta, f'serial-{nome}.log')
        self.sock = os.path.join(self.trab, 'qmp.sock')
        self.proc = None
        self.qmp_s = None
        self.buf = b''
        self.n_print = 0

    def telas(self):
        """O vídeo: sem GPU, o virtio-vga (a sessão de teste usa o pixman). Com --gpu, o virtio-vga-gl (virgl: o Mesa do
        computador que roda o QEMU faz a GPU, por software no CI) e a imagem sabe pelo fw_cfg que NÃO deve forçar o pixman.
        O egl-headless precisa de um /dev/dri/renderD* no computador; sem ele, o sdl com gl numa tela virtual (xvfb-run).
        EKFRASE_QEMU_TELA força uma."""
        if not self.gpu:
            return [['-device', 'virtio-vga', '-display', 'none']]
        sinal = ['-fw_cfg', 'name=opt/ekfrase/gpu,string=1', '-device', 'virtio-vga-gl']
        opcoes = [os.environ['EKFRASE_QEMU_TELA']] if os.environ.get('EKFRASE_QEMU_TELA') else ['egl-headless', 'sdl,gl=on', 'gtk,gl=on']
        return [sinal + ['-display', t] for t in opcoes]

    def rede(self):
        """Sem rede, a não ser no teste das atualizações: aí uma placa virtio cuja rede do QEMU NÃO sai para lugar nenhum
        (restrict=on) e só leva o endereço do "GitHub" do teste (guestfwd) ao servidor local; o endereço vai à imagem pelo
        fw_cfg (o ekfrase-teste.service copia para /run/ekfrase/teste/atualizacoes)."""
        if self.vpn_empresa:
            return self.rede_vpn_empresa()
        if not self.atualizacoes:
            return ['-nic', 'none']
        a = self.atualizacoes
        extra = ['-fw_cfg', 'name=opt/ekfrase/nao-confirmar,string=1'] if self.nao_confirmar else []
        # cmd: um repassador NOVO por conexão (o guestfwd para um tcp: é UMA conexão só: o 2º pedido da casca nunca chegava)
        return ['-nic', f'user,model=virtio-net-pci,restrict=on,guestfwd=tcp:{a.IP_VM}:{a.PORTA_VM}-cmd:python3 {a.repassador} {a.porta}',
                '-fw_cfg', f'name=opt/ekfrase/atualizacoes,string={a.url_vm}', *extra]

    def rede_vpn_empresa(self):
        """A VPN de empresa (W5a): a rede do QEMU também NÃO sai (restrict=on); só os dois ocserv do computador que roda o
        QEMU chegam à máquina, em 10.0.2.100:4443 e :4444 (um repassador novo por conexão, como no das atualizações). O
        que o agente de teste precisa (os servidores, os usuários e as senhas de TESTE, a chave do TOTP) vai num JSON
        pelo fw_cfg opt/ekfrase/vpn-empresa (o ekfrase-teste.service copia para /run/ekfrase/teste/vpn-empresa)."""
        v = self.vpn_empresa
        repassador = os.path.join(self.trab, 'repassar.py')
        with open(repassador, 'w', encoding='utf-8') as f:
            f.write(REPASSADOR)
        para_a_vm = {
            'servidor': f'{IP_VPN}:{PORTA_VPN}', 'usuario': v['usuario'], 'senha': v['senha'],
            'servidor2': f'{IP_VPN}:{PORTA_VPN_2FA}', 'usuario2': v['usuario2'], 'senha2': v['senha2'], 'totp': v['totp'],
            'rede': '192.168.9',
        }
        arquivo = os.path.join(self.trab, 'vpn-empresa.json')
        with open(arquivo, 'w', encoding='utf-8') as f:
            json.dump(para_a_vm, f)
        fwd = [f'guestfwd=tcp:{IP_VPN}:{PORTA_VPN}-cmd:python3 {repassador} {v["porta"]}',
               f'guestfwd=tcp:{IP_VPN}:{PORTA_VPN_2FA}-cmd:python3 {repassador} {v["porta2"]}']
        return ['-nic', ','.join(['user', 'model=virtio-net-pci', 'restrict=on', *fwd]),
                '-fw_cfg', f'name=opt/ekfrase/vpn-empresa,file={arquivo}']

    def relogio(self):
        """A placa do Writer OS guarda a hora LOCAL (raiz/etc/adjtime; como o Windows) e o fuso padrão é o de Brasília;
        o QEMU dá UTC, e a máquina ficava 3 h adiantada (sem internet, o chrony não acerta). Só importa no teste da VPN
        de empresa: o código TOTP do segundo fator depende da hora certa. Aí a placa liga com a hora de Brasília."""
        if not self.vpn_empresa:
            return []
        from datetime import datetime
        from zoneinfo import ZoneInfo
        return ['-rtc', f'base={datetime.now(ZoneInfo("America/Sao_Paulo")).strftime("%Y-%m-%dT%H:%M:%S")}']

    def ligar(self):
        codigo = os.path.join(OVMF, 'OVMF_CODE_4M.secboot.fd' if self.secure else 'OVMF_CODE_4M.fd')
        kvm = os.access('/dev/kvm', os.R_OK | os.W_OK)
        for tela in self.telas():
            if self._ligar(codigo, kvm, tela):
                return
        raise RuntimeError(f'{self.nome}: o QEMU não ligou com nenhuma tela (ver {self.pasta}/qemu-{self.nome}.log)')

    def _ligar(self, codigo, kvm, tela):
        cmd = [
            'qemu-system-x86_64', '-name', 'ekfrase-writer-os',
            '-machine', f'q35,smm=on,accel={"kvm" if kvm else "tcg"}',
            '-cpu', 'host' if kvm else 'max', '-m', '3072', '-smp', '2',
            '-global', 'driver=cfi.pflash01,property=secure,value=on',
            '-drive', f'if=pflash,format=raw,unit=0,file={codigo},readonly=on',
            '-drive', f'if=pflash,format=raw,unit=1,file={self.vars}',
            '-device', 'qemu-xhci,id=xhci',
            '-blockdev', f'driver=file,filename={self.disco},node-name=boot-arquivo',
            '-blockdev', 'driver=raw,file=boot-arquivo,node-name=boot',
            '-device', self.dispositivo_boot(),
            '-blockdev', f'driver=file,filename={self.outro},node-name=outro-arquivo',
            '-blockdev', 'driver=raw,file=outro-arquivo,node-name=outro',
            '-device', 'usb-storage,bus=xhci.0,drive=outro,id=outro',
            *self.dispositivo_interno(),
            *tela, *self.rede(), *self.relogio(),
            '-serial', f'file:{self.serial}',
            '-qmp', f'unix:{self.sock},server=on,wait=off',
        ]
        print(f'-- QEMU ({self.nome}; {"KVM" if kvm else "SEM KVM: lento"}; Secure Boot {"ligado" if self.secure else "desligado"}; {" ".join(tela[-3:])})', flush=True)
        if os.path.exists(self.sock):
            os.remove(self.sock)
        log = open(os.path.join(self.pasta, f'qemu-{self.nome}.log'), 'a')
        self.proc = subprocess.Popen(cmd, stderr=log, stdout=log)
        time.sleep(3)
        if self.proc.poll() is not None:
            log.flush()
            with open(log.name, encoding='utf-8', errors='replace') as f:
                print('   o QEMU não ligou assim: ' + ' | '.join(f.read().strip().splitlines()[-3:]), flush=True)
            return False
        for _ in range(100):
            try:
                self.qmp_s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                self.qmp_s.connect(self.sock)
                break
            except OSError:
                time.sleep(0.2)
        self._ler()  # a saudação
        self.qmp('qmp_capabilities')
        return True

    def fotos_do_boot(self, tempo=60):
        """A tela do boot (o Plymouth com a cara Ekfrase, PLANO §6.3): um print a cada 1,5 s até a serial dizer "boot"."""
        fim = time.time() + tempo
        n = 0
        while time.time() < fim and n < 14 and 'boot' not in self.linhas():
            time.sleep(1.5)
            self.foto(f'plymouth-{n:02d}')
            n += 1

    def _ler(self):
        while b'\n' not in self.buf:
            parte = self.qmp_s.recv(65536)
            if not parte:
                raise RuntimeError('o QMP fechou')
            self.buf += parte
        linha, self.buf = self.buf.split(b'\n', 1)
        return json.loads(linha)

    def qmp(self, comando, **args):
        self.qmp_s.sendall(json.dumps({'execute': comando, 'arguments': args} if args else {'execute': comando}).encode() + b'\n')
        while True:
            r = self._ler()
            if 'return' in r:
                return r['return']
            if 'error' in r:
                raise RuntimeError(f'{comando}: {r["error"]}')

    def tecla(self, *codigos):
        self.qmp('send-key', keys=[{'type': 'qcode', 'data': c} for c in codigos], **{'hold-time': 80})
        time.sleep(0.12)

    def digitar(self, texto):
        for c in texto:
            self.tecla({' ': 'spc'}.get(c, c))

    def foto(self, nome):
        self.n_print += 1
        destino = os.path.join(self.pasta, f'{self.nome}-{self.n_print:02d}-{nome}.png')
        try:
            self.qmp('screendump', filename=destino, format='png')
        except RuntimeError as e:
            print(f'   (sem print: {e})')

    def linhas(self):
        try:
            with open(self.serial, 'rb') as f:
                bruto = f.read().decode('utf-8', 'replace')
        except FileNotFoundError:
            return []
        if '\n' not in bruto:
            return []
        bruto = bruto.rsplit('\n', 1)[0]
        return [l[len('EKFRASE '):].strip() for l in bruto.splitlines() if l.startswith('EKFRASE ')]

    def esperar(self, alvo, desde=0, tempo=180):
        """Espera uma linha da serial (texto exato ou regex) depois da linha `desde`. Devolve o índice ou None."""
        fim = time.time() + tempo
        while time.time() < fim:
            ls = self.linhas()
            for i in range(desde, len(ls)):
                if (ls[i] == alvo) if isinstance(alvo, str) else alvo.search(ls[i]):
                    return i
            if self.proc.poll() is not None:
                return None
            time.sleep(0.5)
        return None

    def boot(self, desde=0, tempo=300):
        i = self.esperar('boot', desde, tempo)
        ok(i is not None, f'{self.nome}: o sistema ligou (a serial disse "boot")')
        return i if i is not None else len(self.linhas())

    def tela(self, teste, desde, tempo=180):
        i = self.esperar(f'tela {teste}', desde, tempo)
        ok(i is not None, f'{self.nome}: a tela "{teste}" abriu')
        if i is not None:
            if teste == 'casca-abrir':
                # O ekfrase-numlock cria um teclado virtual e aperta uma tecla logo depois de a tela da senha abrir: quem digita no
                # mesmo instante pode perder uma letra (causa provável da falha do writer-os-v0.3.24, 24/12/2026).
                self.esperar(re.compile(r'^numlock '), desde, 30)
            time.sleep(1.5)  # o foco chega na opção padrão
        return i

    def parar(self):
        """Desliga a máquina virtual (os discos e as variáveis do firmware ficam, para ligar de novo)."""
        try:
            self.qmp('quit')
        except Exception:
            pass
        if self.proc:
            try:
                self.proc.wait(20)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        if self.qmp_s:
            self.qmp_s.close()
            self.qmp_s = None
        self.buf = b''

    def desligar(self):
        self.parar()
        shutil.rmtree(self.trab, ignore_errors=True)


# ---------- o disco "do computador" para o teste de instalar (PLANO §8c) ----------

M = 1024 ** 2
G = 1024 ** 3


def preparar_interno(caminho, trab):
    """Um disco de 21 GiB como o de um notebook com Windows: GPT com a ESP (FAT32 "SYSTEM", 100 MiB), o "Windows" (NTFS
    de 4 GiB, com um pedaço de dados conhecido no meio), ~16 GiB livres e a "Recovery" (500 MiB) no fim. O teste
    confere, byte a byte (sha256), que as três ficam iguais depois de instalar."""
    tam = 21 * G
    with open(caminho, 'wb') as f:
        f.truncate(tam)
    setores = tam // 512
    ultimo = setores - 34
    rec = ((ultimo - 500 * M // 512) // 2048) * 2048
    subprocess.run(['sgdisk', '-o',
                    '-n', '1:2048:+100M', '-t', '1:EF00', '-c', '1:EFI system partition',
                    '-n', '2:0:+4G', '-t', '2:0700', '-c', '2:Basic data partition',
                    '-n', f'3:{rec}:{ultimo}', '-t', '3:2700', '-c', '3:Basic data partition', caminho],
                   check=True, stdout=subprocess.DEVNULL)
    partes = particoes(caminho)
    esp = os.path.join(trab, 'esp.img')
    subprocess.run(['mkfs.vfat', '-C', '-F', '32', '-n', 'SYSTEM', esp, str(100 * 1024)], check=True, stdout=subprocess.DEVNULL)
    escrever_em(caminho, partes[1][0], esp)
    os.remove(esp)
    ntfs = os.path.join(trab, 'ntfs.img')
    with open(ntfs, 'wb') as f:
        f.truncate(4 * G)
    if shutil.which('mkntfs') and subprocess.run(['mkntfs', '-F', '-Q', '-q', '-L', 'Windows', ntfs], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
        escrever_em(caminho, partes[2][0], ntfs)
    else:
        print('   (sem o mkntfs: o "Windows" é só o pedaço de dados conhecido)', flush=True)
    os.remove(ntfs)
    # "um arquivo conhecido" no meio do Windows e outro na Recovery
    with open(caminho, 'r+b') as f:
        for n in (2, 3):
            f.seek(partes[n][0] + (partes[n][1] - partes[n][0]) // 2)
            f.write(os.urandom(4 * M))


MODELO_LINUX = 'Linux Teste'


def preparar_linux(caminho, trab):
    """O 2º disco do teste de apagar (W3f): 12 GiB, um computador "sem Windows" com o Linux no disco TODO (GPT com a ESP
    de 256 MiB e um ext4 até o fim, sem espaço livre). O teste o apaga inteiro e liga por ele."""
    with open(caminho, 'wb') as f:
        f.truncate(12 * G)
    subprocess.run(['sgdisk', '-o', '-n', '1:2048:+256M', '-t', '1:EF00', '-c', '1:EFI System Partition',
                    '-n', '2:0:0', '-t', '2:8300', '-c', '2:linux', caminho], check=True, stdout=subprocess.DEVNULL)
    partes = particoes(caminho)
    esp = os.path.join(trab, 'esp-linux.img')
    subprocess.run(['mkfs.vfat', '-C', '-F', '32', '-n', 'LINUXESP', esp, str(256 * 1024)], check=True, stdout=subprocess.DEVNULL)
    escrever_em(caminho, partes[1][0], esp)
    os.remove(esp)
    raiz = os.path.join(trab, 'ext4.img')
    with open(raiz, 'wb') as f:
        f.truncate(256 * M)
    subprocess.run(['mkfs.ext4', '-q', '-F', '-L', 'ubuntu', raiz], check=True, stdout=subprocess.DEVNULL)
    escrever_em(caminho, partes[2][0], raiz)
    os.remove(raiz)


def particoes(caminho):
    """{número: (início, fim) em bytes} pela GPT do arquivo (o sgdisk lê arquivo também)."""
    saida = subprocess.run(['sgdisk', '-p', caminho], check=True, capture_output=True, text=True).stdout
    partes = {}
    for l in saida.splitlines():
        m = re.match(r'^\s+(\d+)\s+(\d+)\s+(\d+)\s', l)
        if m:
            partes[int(m.group(1))] = (int(m.group(2)) * 512, (int(m.group(3)) + 1) * 512)
    return partes


def partuuid(caminho, n):
    saida = subprocess.run(['sgdisk', '-i', str(n), caminho], check=True, capture_output=True, text=True).stdout
    m = re.search(r'^Partition unique GUID: (\S+)', saida, re.M)
    return m.group(1).lower() if m else '?'


def nomes_das_particoes(caminho):
    saida = subprocess.run(['sgdisk', '-p', caminho], check=True, capture_output=True, text=True).stdout
    return {int(m.group(1)): m.group(2).strip() for l in saida.splitlines() if (m := re.match(r'^\s+(\d+)\s+\d+\s+\d+\s+\S+ \S+\s+\S+\s+(.*)$', l))}


def escrever_em(caminho, inicio, origem):
    with open(origem, 'rb') as o, open(caminho, 'r+b') as d:
        d.seek(inicio)
        while bloco := o.read(4 * M):
            if bloco.count(0) == len(bloco):
                d.seek(len(bloco), 1)
            else:
                d.write(bloco)


def somas(caminho, partes):
    """O sha256 de cada partição (e da GPT de antes delas), lido do arquivo."""
    import hashlib
    r = {}
    with open(caminho, 'rb') as f:
        for n, (a, b) in sorted(partes.items()):
            h = hashlib.sha256()
            f.seek(a)
            falta = b - a
            while falta > 0:
                bloco = f.read(min(falta, 8 * M))
                if not bloco:
                    break
                h.update(bloco)
                falta -= len(bloco)
            r[n] = h.hexdigest()
    return r


def gravados(ls, desde):
    return [int(m.group(1)) for l in ls[desde:] if (m := re.fullmatch(r'gravado (\d+)', l))]


def teste_completo(imagem, pasta):
    q = Qemu(imagem, pasta, secure=True, nome='sb-ligado')
    q.ligar()
    try:
        # ---------- boot 1: os testes 1, 2 e 3, e o primeiro uso ----------
        q.fotos_do_boot()
        b = q.boot()
        q.foto('boot')
        ok(q.esperar(re.compile(r'^particao ok '), b, 60) is not None, '1. a partição de dados foi criada e montada')
        conf = q.esperar('binarios conferidos', b, 60)
        ls = q.linhas()
        do_boot = ls[b:conf] if conf is not None else ls[b:]
        ok(conf is not None and not [l for l in do_boot if l.startswith('sobrou ')], '2. nenhum sudo, su, doas, pkexec, login, getty, apt, dpkg: ' + ', '.join(l for l in do_boot if l.startswith('sobrou ')))
        ok(not [l for l in do_boot if l.startswith('suid ')], '2. nenhum programa SUID: ' + ', '.join(l for l in do_boot if l.startswith('suid ')))
        ok(q.esperar('grupos writer', b, 30) is not None, '2. o writer só está no grupo dele (sem sudo, wheel, adm, disk)')
        ok(q.esperar('shell-root /usr/sbin/nologin', b, 30) is not None, '2. o root não tem shell')
        ok(q.esperar('root L', b, 30) is not None, '2. a senha do root está trancada')
        ok(q.esperar('secureboot 1', b, 30) is not None, '2. o Secure Boot está LIGADO (shim e GRUB do Debian passaram)')
        # FB-0051 b: no reinício, o BootNext vai para a entrada de onde ligou (o Reiniciar volta ao Writer OS, não ao Windows)
        ok(q.esperar('voltar habilitado enabled', b, 30) is not None, 'o ekfrase-voltar.service está ligado no reboot.target')
        i = q.esperar(re.compile(r'^voltar atual '), b, 30)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(re.fullmatch(r'voltar atual ([0-9A-Fa-f]{4}) proximo \1', l) is not None, f'reiniciar: BootNext = BootCurrent ({l})')
        # o boot mais rápido (P3b): o GRUB passou o PARTUUID da partição de onde ligou e o live-boot montou essa mesma
        i = q.esperar(re.compile(r'^midia '), b, 30)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(re.fullmatch(r'midia /dev/disk/by-partuuid/\S+ = \S+', l) is not None, f'o live-boot vai direto à partição do GRUB, pelo PARTUUID ({l})')
        i = q.esperar(re.compile(r'^medida squashfs-montado'), b, 10)
        print(f'   {q.linhas()[i] if i is not None else "medida squashfs-montado: sem resposta"} (segundos desde o kernel)', flush=True)

        # ligou pelo pendrive: "Como você quer usar?" vem depois do idioma; Enter = só pelo pendrive (18/11)
        for teste in ['os-idioma', 'os-uso', 'os-teclado', 'os-fuso']:
            if q.tela(teste, b, 240) is None:
                q.foto(f'sem-{teste}')
                # o que a sessão escreveu (o relato manda quando a janela não aparece) e o fim do relato
                q.esperar(re.compile(r'^diario '), b, 60)
                time.sleep(3)
                for l in q.linhas()[b:]:
                    if l.startswith('diario ') or l.startswith('medida ') or l.startswith('agente') or l.startswith('quedas') or l.startswith('renderer'):
                        print('   ' + l, flush=True)
                return
            q.foto(teste)
            q.tecla('ret')
        if q.tela('casca-criar-senha', b, 60) is None:
            q.foto('sem-senha')
            return
        ok(True, '3. o app abre (a senha nova do primeiro uso)')
        q.foto('senha')
        q.digitar(SENHA)
        q.tecla('tab')
        q.digitar(SENHA)
        q.tecla('ret')
        for teste in ['casca-espelho', 'os-wifi']:
            if q.tela(teste, b, 60) is not None:
                q.foto(teste)
                q.tecla('ret')
        ok(q.esperar('texto falta', b, 60) is not None, 'no primeiro boot, o texto de teste ainda não existe')
        ok(q.esperar('usb ok', b, 60) is not None, 'o 2º pendrive (OUTRO) monta e aceita um arquivo')
        ok(q.esperar('interno negado', b, 60) is not None, 'o disco interno (virtio) NÃO monta')
        # a VPN (PLANO §7, W4): o agente importa um .conf de WireGuard pelo ekfrase-vpn.service, como a tela faz
        i = q.esperar(re.compile(r'^vpn importar '), b, 90)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(l == 'vpn importar ok', f'a VPN: o nmcli connection import aceitou o .conf de WireGuard ({l})')
        i = q.esperar(re.compile(r'^vpn dono '), b, 20)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(l == 'vpn dono user:writer', f'a VPN: a conexão importada é do writer ({l})')
        ok(q.esperar('gravado 5', b, 60) is not None, 'o agente grava')
        ok(q.esperar('diagnostico ok', b, 240) is not None, 'o diagnóstico foi gravado na EKFRASE-DADOS (Ekfrase Writer/.diagnostico)')
        ok(q.esperar('diagnostico mac 0', b, 5) is not None, 'o diagnóstico não tem o endereço (MAC) da placa de rede (Bloco F)')
        ok(q.esperar('quedas 0', b, 5) is not None, 'a sessão não caiu nenhuma vez')
        i = q.esperar(re.compile(r'^diagnostico renderer '), b, 5)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(re.fullmatch(r'diagnostico renderer (auto|pixman)', l) is not None, f'o diagnóstico (root, achado 2) ainda lê o que a sessão escreveu ({l})')
        i = q.esperar(re.compile(r'^opcoes-dados '), b, 5)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok('nosymfollow' in l.split(' ', 1)[-1].split(','), f'a EKFRASE-DADOS monta sem seguir links (achado 1: {l})')
        # o Num Lock (18/11): o ekfrase-numlock apertou numa tecla virtual e a luz do teclado do QEMU acendeu
        i = q.esperar(re.compile(r'^numlock '), b, 60)
        ok(i is not None and q.linhas()[i] == 'numlock ligado', f'o Num Lock fica ligado na sessão ({q.linhas()[i] if i is not None else "sem resposta"})')
        i = q.esperar(re.compile(r'^brilho '), b, 10)
        print(f'   {q.linhas()[i] if i is not None else "brilho: sem resposta"} (a máquina virtual não tem luz de tela; o 50% se vê no notebook)', flush=True)
        for l in q.linhas()[b:]:
            if l.startswith('tempo'):
                print('   ' + l, flush=True)
        # as medidas (P3) saem até 150 s depois da janela: espera a última do 1º boot
        q.esperar(re.compile(r'^medida memoria 150s '), b, 120)
        time.sleep(2)
        q.foto('conta')

        # ---------- boot 2: o teste 4 (escrever → reiniciar → o texto está lá) ----------
        q.qmp('system_reset')
        b = q.boot(b + 1)
        if q.tela('casca-abrir', b, 240) is None:
            q.foto('sem-abrir')
            return
        q.foto('senha-de-novo')
        q.digitar(SENHA)
        q.tecla('ret')
        abriu = q.esperar('texto ok', b, 60) is not None
        ok(abriu, '4. escrever → reiniciar → a senha → o texto está lá')
        if not abriu:
            q.foto('depois-da-senha')  # a senha recusada, ou o que ficou na tela
        ok(q.esperar('integridade ok', b, 60) is not None, '4. o banco está íntegro')
        i = q.esperar(re.compile(r'^vpns \d+$'), b, 60)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(l == 'vpns 1', f'a VPN volta do cofre no outro boot ({l})')

        # ---------- arrancar o pendrive no meio de uma gravação ----------
        inicio = len(q.linhas())
        fim = time.time() + 60
        while time.time() < fim and len(gravados(q.linhas(), inicio)) < 20:
            time.sleep(0.3)
        ok(len(gravados(q.linhas(), inicio)) >= 20, 'o agente gravou 20 vezes antes de arrancar o pendrive')
        q.qmp('device_del', id='pendrive')
        time.sleep(4)
        contados = gravados(q.linhas(), inicio)
        ultimo_contado = max(contados) if contados else 0
        print(f'   o pendrive saiu; a última gravação contada foi a {ultimo_contado}')
        q.qmp('device_add', driver='usb-storage', bus='xhci.0', drive='boot', id='pendrive', bootindex=1)
        time.sleep(2)
        q.qmp('system_reset')

        b = q.boot(len(q.linhas()))
        if q.tela('casca-abrir', b, 240) is None:
            q.foto('sem-abrir-depois-de-arrancar')
            return
        q.digitar(SENHA)
        q.tecla('ret')
        ok(q.esperar('texto ok', b, 60) is not None, 'arrancar: o banco abre e o texto está lá')
        ok(q.esperar('integridade ok', b, 60) is not None, 'arrancar: integrity_check = ok')
        i = q.esperar(re.compile(r'^ultimo \d+$'), b, 30)
        ultimo = int(q.linhas()[i].split()[1]) if i is not None else -1
        ok(ultimo >= ultimo_contado, f'arrancar: a última gravação contada ({ultimo_contado}) está no banco (lá: {ultimo})')
        time.sleep(3)
        q.foto('depois-de-arrancar')
    finally:
        # as medidas de todos os boots (a janela, a memória, o disco): só informam, para comparar uma casca com outra
        boot = 0
        for l in q.linhas():
            if l == 'boot':
                boot += 1
            elif l.startswith('medida '):
                print(f'   boot {boot}: {l}', flush=True)
        q.desligar()


def teste_instalar(imagem, pasta, srv=None):
    """INSTALAR NO COMPUTADOR (PLANO §8c, fase 3d). O "computador" tem um NVMe com a ESP e o NTFS do "Windows", espaço
    livre e a Recovery no fim. Pelo pendrive: o primeiro uso, a senha, o agente escreve o texto de teste; o menu do
    sistema → End ("Instalar neste computador") → Instalar (levando os textos). Confere: as partições de antes iguais
    byte a byte, as duas novas (EKFRASE-BOOT e EKFRASE-DADOS), o BootOrder de antes com a entrada nova no FIM. Depois
    liga PELO DISCO (o pendrive continua na porta, em segundo) e acha o texto que foi levado."""
    q = Qemu(imagem, pasta, secure=True, nome='instalar', interno_gpt=True)
    antes_partes = particoes(q.interno)
    antes = somas(q.interno, antes_partes)
    q.ligar()
    try:
        b = q.boot()
        ok(q.esperar('lugar usb', b, 180) is not None, 'instalar: ligou pelo pendrive (lugar usb)')
        for teste in ['os-idioma', 'os-uso', 'os-teclado', 'os-fuso']:
            if q.tela(teste, b, 240) is None:
                q.foto(f'sem-{teste}')
                return
            q.tecla('ret')
        if q.tela('casca-criar-senha', b, 60) is None:
            return
        q.digitar(SENHA)
        q.tecla('tab')
        q.digitar(SENHA)
        q.tecla('ret')
        for teste in ['casca-espelho', 'os-wifi']:
            if q.tela(teste, b, 60) is not None:
                q.tecla('ret')
        ok(q.esperar('gravado 5', b, 90) is not None, 'instalar: o texto de teste foi escrito no pendrive')
        i = q.esperar(re.compile(r'^bootorder '), b, 30)
        ordem_antes = q.linhas()[i].split(' ', 1)[1] if i is not None else '?'
        print(f'   BootOrder antes: {ordem_antes}', flush=True)
        ok(ordem_antes != '?', 'instalar: o agente leu o BootOrder do firmware')
        time.sleep(2)
        q.foto('antes-do-menu')
        # o menu do sistema: o último item é "Instalar neste computador"
        q.tecla('ctrl', 'alt', 's')
        time.sleep(2)
        q.tecla('end')
        time.sleep(0.5)
        q.foto('menu-instalar')
        q.tecla('ret')
        if q.tela('os-instalar', b, 30) is None:
            q.foto('sem-instalar')
            return
        time.sleep(4)  # o consultar do serviço e o foco em "Instalar"
        q.foto('instalar')
        q.tecla('ret')
        i = q.esperar(re.compile(r'^instalar '), b, 900)
        resultado = q.linhas()[i] if i is not None else 'instalar: sem resposta'
        q.foto('depois-de-instalar')
        if not ok(resultado == 'instalar ok', f'instalar: o serviço instalou ({resultado})'):
            for l in q.linhas()[b:]:
                if l.startswith('diario ') or l.startswith('erro'):
                    print('   ' + l, flush=True)
            return
        ok(q.tela('os-instalado', b, 30) is not None, 'instalar: a tela final (o tutorial) abriu')
        i = q.esperar(re.compile(r'^bootorder '), i, 30)
        ordem_depois = q.linhas()[i].split(' ', 1)[1] if i is not None else '?'
        j = q.esperar(re.compile(r'^entrada-writer '), i or b, 10)
        entrada = q.linhas()[j].split(' ', 1)[1] if j is not None else '?'
        print(f'   BootOrder depois: {ordem_depois} (a entrada do Writer OS: Boot{entrada})', flush=True)
        # o nome da entrada o próprio ekfrase-instalar.sh confere (efibootmgr) antes do "ok"; o writer pode não ter como
        # ler o Boot#### no efivarfs. Aqui: a ordem de antes, intacta, e UMA entrada nova, no fim.
        nova = ordem_depois[len(ordem_antes) + 1:] if ordem_depois.startswith(ordem_antes + ',') else ''
        ok(re.fullmatch(r'[0-9A-F]{4}', nova) is not None and nova not in ordem_antes.split(',') and entrada in ('?', nova),
           f'instalar: o BootOrder de antes continua, com a entrada do Writer OS no FIM ({ordem_antes} → {ordem_depois})')
        time.sleep(2)
        q.foto('instalado')
        q.parar()

        # ---------- o disco: o que existia está igual, byte a byte; as duas partições novas existem ----------
        depois = somas(q.interno, antes_partes)
        for n in sorted(antes):
            ok(antes[n] == depois[n], f'instalar: a partição {n} (ESP, Windows, Recovery) ficou igual, byte a byte')
        nomes = nomes_das_particoes(q.interno)
        print(f'   partições depois: {nomes}', flush=True)
        ok(sorted(nomes.values()).count('EKFRASE-BOOT') == 1 and sorted(nomes.values()).count('EKFRASE-DADOS') == 1, 'instalar: as partições EKFRASE-BOOT e EKFRASE-DADOS existem')
        ok(all(particoes(q.interno)[n] == antes_partes[n] for n in antes_partes), 'instalar: as partições de antes não mudaram de lugar nem de tamanho')

        # ---------- ligar pelo disco do computador, com o pendrive na porta (em segundo) ----------
        q.boot_interno = True
        # ligado pelo disco, ele também se atualiza (§4): a rede só até o "GitHub" do teste
        q.atualizacoes = srv
        os.rename(q.serial, q.serial.replace('.log', '-pendrive.log'))
        q.ligar()
        b = q.boot(0)
        ok(q.esperar('lugar computador', b, 120) is not None, 'pelo disco: o sistema ligou do disco do computador (lugar computador)')
        # FB-0051 b: também ligado pelo disco do computador, o Reiniciar volta ao Writer OS
        i = q.esperar(re.compile(r'^voltar atual '), b, 30)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(re.fullmatch(r'voltar atual ([0-9A-Fa-f]{4}) proximo \1', l) is not None, f'pelo disco, reiniciar: BootNext = BootCurrent ({l})')
        i = q.esperar(re.compile(r'^midia '), b, 30)
        print(f'   {q.linhas()[i] if i is not None else "midia: sem resposta"}', flush=True)
        if q.tela('casca-abrir', b, 240) is None:
            q.foto('sem-abrir-pelo-disco')
            return
        q.foto('senha-pelo-disco')
        q.digitar(SENHA)
        q.tecla('ret')
        ok(q.esperar('texto ok', b, 60) is not None, 'pelo disco: a senha de antes abre e o texto levado do pendrive está lá')
        ok(q.esperar('integridade ok', b, 60) is not None, 'pelo disco: o banco está íntegro')
        _, l = linha_de(q, re.compile(r'^lado '), b, 30)
        ok(l.startswith('lado live '), f'pelo disco: o instalar copiou a cópia A, a que estava ligada ({l})')
        _, l = linha_de(q, re.compile(r'^escrita '), b, 10)
        ok(l == 'escrita 67108864 16777216', f'pelo disco: no máximo 64 MB esperam na memória para ir ao disco ({l})')
        time.sleep(3)
        q.foto('estante-pelo-disco')
        if not srv or not esperar_pronta(q, srv, b, 'pelo disco'):
            return
        # o disco grava o que ficou no cache (o download de ~560 MB acabou de sair da EKFRASE-DADOS)
        time.sleep(5)
        q.qmp('system_reset')
        b = q.boot(len(q.linhas()))
        ok(q.esperar('lugar computador', b, 120) is not None, 'pelo disco, atualizado: ligou de novo pelo disco do computador')
        _, l = linha_de(q, re.compile(r'^lado '), b, 60)
        ok(l == f'lado live-b {srv.versao}', f'pelo disco, atualizado: ligou pela cópia B ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao (confirmada|nao-confirmou|sem-confirmar) '), b, 300)
        ok(l == f'atualizacao confirmada live-b {srv.versao}', f'pelo disco, atualizado: a casca confirmou ({l})')
        ok(q.esperar('particao ok exfat', b, 30) is not None, 'pelo disco, atualizado: a EKFRASE-DADOS do disco montou')
        if q.tela('casca-abrir', b, 120) is not None:
            q.digitar(SENHA)
            q.tecla('ret')
            ok(q.esperar('texto ok', b, 60) is not None, 'pelo disco, atualizado: a senha abre e o texto continua lá')
        else:
            q.foto('sem-abrir-pela-b')
            for l in q.linhas()[b:]:
                if l.startswith(('dados ', 'particao', 'tela ', 'atualizacao', 'agente', 'erro')):
                    print('   ' + l, flush=True)
    finally:
        q.desligar()


def teste_apagar(imagem, pasta):
    """APAGAR O DISCO INTEIRO (W3f, PLANO §8c item 3). O "computador" tem o NVMe do "Windows" (com espaço livre) e um 2º
    disco SATA só com Linux, sem espaço. Pelo pendrive: o primeiro uso, a senha, o texto de teste; Ctrl+Alt+S → End →
    "Instalar neste computador" → Tab até "Outras opções" → o 1º disco da lista (os sem Windows vêm antes) → o nome
    digitado → Enter. Confere: o NVMe do Windows igual byte a byte; o 2º disco só com EKFRASE-BOOT e EKFRASE-DADOS; o
    BootOrder com a entrada nova em PRIMEIRO. Depois liga SEM bootindex (o firmware segue o BootOrder, com o pendrive
    na porta) e exige ter ligado por ele (lugar computador, o PARTUUID do 2º disco) com o texto levado."""
    q = Qemu(imagem, pasta, secure=True, nome='apagar', interno_gpt=True, segundo_linux=True)
    antes_partes = particoes(q.interno)
    antes = somas(q.interno, antes_partes)
    q.ligar()
    try:
        b = q.boot()
        ok(q.esperar('lugar usb', b, 180) is not None, 'apagar: ligou pelo pendrive (lugar usb)')
        for teste in ['os-idioma', 'os-uso', 'os-teclado', 'os-fuso']:
            if q.tela(teste, b, 240) is None:
                q.foto(f'sem-{teste}')
                return
            q.tecla('ret')
        if q.tela('casca-criar-senha', b, 60) is None:
            return
        q.digitar(SENHA)
        q.tecla('tab')
        q.digitar(SENHA)
        q.tecla('ret')
        for teste in ['casca-espelho', 'os-wifi']:
            if q.tela(teste, b, 60) is not None:
                q.tecla('ret')
        ok(q.esperar('gravado 5', b, 90) is not None, 'apagar: o texto de teste foi escrito no pendrive')
        time.sleep(2)
        q.tecla('ctrl', 'alt', 's')
        time.sleep(2)
        q.tecla('end')
        time.sleep(0.5)
        q.tecla('ret')
        if q.tela('os-instalar', b, 30) is None:
            q.foto('sem-instalar')
            return
        time.sleep(4)  # o consultar do serviço e o foco em "Instalar"
        # "Outras opções" vem logo depois de "Instalar"; aberto, o primeiro disco é o sem Windows
        q.tecla('tab')
        q.tecla('ret')
        time.sleep(1)
        q.tecla('tab')
        q.tecla('ret')
        time.sleep(1.5)
        q.foto('apagar-escolhido')
        q.digitar(MODELO_LINUX.lower())
        time.sleep(0.5)
        q.foto('apagar-nome')
        q.tecla('ret')
        i = q.esperar(re.compile(r'^instalar '), b, 900)
        resultado = q.linhas()[i] if i is not None else 'instalar: sem resposta'
        q.foto('depois-de-apagar')
        if not ok(resultado == 'instalar ok', f'apagar: o serviço apagou o 2º disco e instalou ({resultado})'):
            for l in q.linhas()[b:]:
                if l.startswith('diario ') or l.startswith('erro'):
                    print('   ' + l, flush=True)
            return
        ok(q.tela('os-instalado', b, 30) is not None, 'apagar: a tela final abriu')
        i = q.esperar(re.compile(r'^bootorder '), i, 30)
        ordem = q.linhas()[i].split(' ', 1)[1] if i is not None else '?'
        j = q.esperar(re.compile(r'^entrada-writer '), i or b, 10)
        entrada = q.linhas()[j].split(' ', 1)[1] if j is not None else '?'
        print(f'   BootOrder depois: {ordem} (a entrada do Writer OS: Boot{entrada})', flush=True)
        primeira = ordem.split(',')[0]
        ok(re.fullmatch(r'[0-9A-F]{4}', primeira) is not None and entrada in ('?', primeira),
           f'apagar: a entrada do Writer OS ficou em PRIMEIRO no BootOrder ({ordem})')
        time.sleep(2)
        q.foto('apagou')
        q.parar()

        # ---------- o NVMe do "Windows" intacto; o 2º disco só com o Writer OS ----------
        depois = somas(q.interno, antes_partes)
        ok(all(antes[n] == depois[n] for n in antes) and particoes(q.interno) == antes_partes,
           'apagar: o disco do Windows ficou igual, byte a byte, e sem partição nova')
        nomes = nomes_das_particoes(q.linux)
        partes = particoes(q.linux)
        print(f'   o 2º disco depois: {nomes} {partes}', flush=True)
        ok(nomes == {1: 'EKFRASE-BOOT', 2: 'EKFRASE-DADOS'}, 'apagar: o 2º disco tem só EKFRASE-BOOT e EKFRASE-DADOS')
        ok(2 in partes and partes[2][1] >= 12 * G - 2 * M, 'apagar: a EKFRASE-DADOS vai até o fim do disco')
        boot_linux = partuuid(q.linux, 1)

        # ---------- ligar pelo BootOrder (sem bootindex), com o pendrive na porta ----------
        q.pela_ordem = True
        os.rename(q.serial, q.serial.replace('.log', '-pendrive.log'))
        q.ligar()
        b = q.boot(0)
        ok(q.esperar('lugar computador', b, 120) is not None, 'pelo BootOrder: ligou pelo 2º disco, não pelo pendrive (lugar computador)')
        i = q.esperar(re.compile(r'^midia '), b, 30)
        midia = q.linhas()[i] if i is not None else 'midia: sem resposta'
        print(f'   {midia} (o 2º disco: {boot_linux})', flush=True)
        ok(boot_linux in midia.lower(), 'pelo BootOrder: o sistema veio da EKFRASE-BOOT do 2º disco')
        if q.tela('casca-abrir', b, 240) is None:
            q.foto('sem-abrir-pelo-2o-disco')
            return
        q.digitar(SENHA)
        q.tecla('ret')
        ok(q.esperar('texto ok', b, 60) is not None, 'pelo 2º disco: a senha de antes abre e o texto levado está lá')
        time.sleep(3)
        q.foto('estante-pelo-2o-disco')
    finally:
        q.desligar()


# ---------- as atualizações (docs/ATUALIZACOES.md §4, U1) ----------

def sha256_de(caminho):
    h = hashlib.sha256()
    with open(caminho, 'rb') as f:
        while bloco := f.read(8 * M):
            h.update(bloco)
    return h.hexdigest()


REPASSADOR = '''import os, socket, sys, threading
s = socket.create_connection(('127.0.0.1', int(sys.argv[1])))
def para_o_servidor():
    while True:
        b = os.read(0, 65536)
        if not b:
            break
        s.sendall(b)
    try:
        s.shutdown(socket.SHUT_WR)
    except OSError:
        pass
threading.Thread(target=para_o_servidor, daemon=True).start()
while True:
    b = s.recv(65536)
    if not b:
        break
    while b:
        n = os.write(1, b)
        b = b[n:]
'''


def asar_minimo(arquivos):
    """Um app.asar com estes arquivos (o formato do Electron: o tamanho do cabeçalho num Pickle, o JSON da árvore num
    Pickle, depois os arquivos em fila)."""
    corpo = b''
    tabela = {}
    for nome, dados in arquivos.items():
        tabela[nome] = {'size': len(dados), 'offset': str(len(corpo))}
        corpo += dados
    j = json.dumps({'files': tabela}).encode()
    pad = (4 - len(j) % 4) % 4
    cab = struct.pack('<II', 4 + len(j) + pad, len(j)) + j + b'\0' * pad
    return struct.pack('<II', 4, len(cab)) + cab + corpo


class ServidorAtualizacao:
    """O "GitHub" do teste: a API dos Releases (só o que a casca pede) e os arquivos de UMA atualização maior que a
    imagem (os arquivos de sai/ que o montar.sh deixou, com o nome da versão nova), com o manifesto assinado pela chave
    de teste. A máquina virtual chega aqui por http://10.0.2.100:8080 (o guestfwd do QEMU)."""
    IP_VM = '10.0.2.100'
    PORTA_VM = 8080

    def __init__(self, imagem, app=None):
        """`app`: só o pacote do app (U3), `'bom'` (o app.asar da imagem) ou `'cai'` (um app que sai logo ao abrir)."""
        pasta = os.path.dirname(os.path.abspath(imagem))
        m = re.match(r'^ekfrase-writer-os-(.+)-teste\.img$', os.path.basename(imagem))
        self.de = m.group(1) if m else '?'
        x = re.match(r'^(\d+)\.(\d+)\.(\d+)', self.de)
        self.versao = f'{x[1]}.{x[2]}.{int(x[3]) + 1}' if x else '9.9.9'
        self.url_vm = f'http://{self.IP_VM}:{self.PORTA_VM}'
        self.trab = tempfile.mkdtemp(prefix='ekfrase-atualizacao-')
        self.arquivos = {}
        self.pedidos = []
        # cada download: o arquivo, de onde, quanto foi e como acabou (ok, caiu, enviando = ainda aberto)
        self.contas = []
        self.enviados = 0
        chave = os.path.join(pasta, 'teste-atualizacao.key')
        lista = []
        if app:
            # SÓ O APP (docs/ATUALIZACOES.md §8): o app.asar e a base que o montar.sh deixou em saida/; nada da imagem inteira
            # (se a base não bater, a casca fica em dia em vez de cair na imagem, e o teste acusa)
            origem = os.path.join(pasta, f'ekfrase-writer-os-{self.de}.app.bin')
            arq_base = os.path.join(pasta, f'ekfrase-writer-os-{self.de}.app.base')
            if not os.path.exists(origem) or not os.path.exists(arq_base) or not os.path.exists(chave):
                raise RuntimeError(f'faltam os arquivos do app em {pasta} ({os.path.basename(origem)}, .app.base, teste-atualizacao.key): o montar.sh os faz')
            with open(arq_base, encoding='utf-8') as f:
                base = f.read().strip()
            if app == 'cai':
                origem = os.path.join(self.trab, 'cai.asar')
                with open(origem, 'wb') as f:
                    f.write(asar_minimo({'package.json': b'{"name":"cai","main":"main.js"}', 'main.js': b'process.exit(3);\n'}))
            nome = f'ekfrase-writer-os-{self.versao}.app.bin'
            self.arquivos[nome] = origem
            lista.append({'papel': 'app.asar', 'nome': nome, 'tamanho': os.path.getsize(origem), 'sha256': sha256_de(origem)})
            manifesto = os.path.join(self.trab, f'ekfrase-writer-os-{self.versao}.app.json')
            with open(manifesto, 'w', encoding='utf-8') as f:
                json.dump({'app': 'ekfrase-writer-os', 'versao': self.versao, 'canal': 'estavel', 'base': base, 'arquivos': lista}, f)
        else:
            for papel in ('squashfs', 'vmlinuz', 'initrd', 'grub.cfg'):
                origem = os.path.join(pasta, f'ekfrase-writer-os-{self.de}.{papel}')
                if not os.path.exists(origem) or not os.path.exists(chave) or not os.path.exists(os.path.join(pasta, 'teste-atualizacao.pub')):
                    raise RuntimeError(f'faltam os arquivos da atualização em {pasta} ({os.path.basename(origem)}, teste-atualizacao.key e .pub): o montar.sh os faz')
                nome = f'ekfrase-writer-os-{self.versao}.{papel}'
                self.arquivos[nome] = origem
                lista.append({'papel': papel, 'nome': nome, 'tamanho': os.path.getsize(origem), 'sha256': sha256_de(origem)})
            manifesto = os.path.join(self.trab, f'ekfrase-writer-os-{self.versao}.atualizacao.json')
            with open(manifesto, 'w', encoding='utf-8') as f:
                json.dump({'app': 'ekfrase-writer-os', 'versao': self.versao, 'canal': 'estavel', 'arquivos': lista}, f)
        # A TROCA DE CHAVE (docs/ATUALIZACOES.md §7): o manifesto é assinado por uma chave NOVA, sorteada aqui, que um aviso
        # de chave nova assinado pela chave de teste (a gênese de teste da imagem) anuncia, aposentando a de teste. Sem o
        # aviso, a casca e o serviço root recusariam a atualização; com ele, a cadeia fecha nos dois.
        nova_pub = os.path.join(self.trab, 'nova.pub')
        nova_key = os.path.join(self.trab, 'nova.key')
        subprocess.run(['minisign', '-G', '-W', '-f', '-p', nova_pub, '-s', nova_key], check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        def pub(arquivo):
            # o id sai da própria chave (bytes 2 a 10, ao contrário, 16 letras): o comentário do minisign o escreve sem os
            # zeros da frente, e a chave sorteada que começava com 0 dava um aviso recusado (o app-cai da writer-os-v0.3.17)
            with open(arquivo, encoding='utf-8') as f:
                l = [x.strip() for x in f if x.strip()]
            return base64.b64decode(l[1])[2:10][::-1].hex().upper(), l[1]
        id_teste, _ = pub(os.path.join(pasta, 'teste-atualizacao.pub'))
        id_nova, chave_nova = pub(nova_pub)
        aviso = os.path.join(self.trab, 'ekfrase-chave-0001.aviso.json')
        with open(aviso, 'w', encoding='utf-8', newline='\n') as f:
            json.dump({'ekfrase': 'aviso-de-chave', 'v': 1, 'n': 1, 'anterior': None, 'data': '2027-03-01', 'motivo': 'rotina',
                       'texto': 'Aviso de TESTE do qemu.py: a chave sorteada agora substitui a de teste da imagem.',
                       'nova': {'id': id_nova, 'chave': chave_nova, 'papeis': ['lancamentos', 'avisos']}, 'aposentar': [id_teste]}, f, indent=2)
            f.write('\n')
        subprocess.run(['minisign', '-S', '-s', chave, '-m', aviso, '-t', 'Ekfrase aviso de chave 1'], check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        subprocess.run(['minisign', '-S', '-s', nova_key, '-m', manifesto, '-t', f'Ekfrase Writer OS {self.versao} {"app" if app else "atualizacao"}'],
                       check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        for f in (manifesto, manifesto + '.minisig', aviso, aviso + '.minisig'):
            self.arquivos[os.path.basename(f)] = f
        print(f'-- a atualização do teste{" (só o app, " + app + ")" if app else ""}: {self.de} → {self.versao} ({sum(a["tamanho"] for a in lista) // M} MB)', flush=True)
        servidor = self

        class Pedido(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                servidor.pedidos.append(self.path)
                if self.path == '/repos/cyfilho/ekfrase/releases?per_page=50':
                    corpo = json.dumps([{
                        'tag_name': f'writer-os-v{servidor.versao}', 'draft': False, 'prerelease': False,
                        'assets': [{'name': n, 'browser_download_url': f'{servidor.url_vm}/d/{n}', 'size': os.path.getsize(c)} for n, c in servidor.arquivos.items()],
                    }]).encode()
                    self.send_response(200)
                    self.send_header('content-type', 'application/json')
                    self.send_header('content-length', str(len(corpo)))
                    self.end_headers()
                    self.wfile.write(corpo)
                    return
                caminho = servidor.arquivos.get(self.path[3:]) if self.path.startswith('/d/') else None
                if not caminho:
                    self.send_response(404)
                    self.send_header('content-length', '0')
                    self.end_headers()
                    return
                # o pedaço que falta (Range: bytes=N-), como o GitHub: a casca retoma de onde parou
                tamanho = os.path.getsize(caminho)
                m = re.match(r'^bytes=(\d+)-$', self.headers.get('range') or '')
                inicio = int(m[1]) if m and int(m[1]) < tamanho else 0
                conta = {'pedido': self.path[3:], 'de': inicio, 'enviados': 0, 'total': tamanho - inicio, 'fim': 'enviando'}
                servidor.contas.append(conta)
                if inicio:
                    self.send_response(206)
                    self.send_header('content-range', f'bytes {inicio}-{tamanho - 1}/{tamanho}')
                else:
                    self.send_response(200)
                self.send_header('content-length', str(tamanho - inicio))
                self.end_headers()
                try:
                    with open(caminho, 'rb') as f:
                        f.seek(inicio)
                        while bloco := f.read(1 * M):
                            self.wfile.write(bloco)
                            conta['enviados'] += len(bloco)
                            servidor.enviados += len(bloco)
                    self.wfile.flush()
                    conta['fim'] = 'ok'
                except OSError as e:
                    # a conexão caiu do lado da máquina virtual (ou do repassador)
                    conta['fim'] = f'caiu ({type(e).__name__})'

        # o repassador do guestfwd: a entrada e a saída padrão (a conexão da máquina virtual) ligadas ao servidor local
        self.repassador = os.path.join(self.trab, 'repassar.py')
        with open(self.repassador, 'w', encoding='utf-8') as f:
            f.write(REPASSADOR)
        self.http = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Pedido)
        self.porta = self.http.server_address[1]
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def fechar(self):
        self.http.shutdown()
        shutil.rmtree(self.trab, ignore_errors=True)


# ---------- a VPN de empresa (W5a; PLANO §7, "VPN de empresa") ----------

IP_VPN = '10.0.2.100'
PORTA_VPN = 4443
PORTA_VPN_2FA = 4444


def teste_vpn_empresa(imagem, pasta):
    """A VPN DE EMPRESA (openconnect) contra dois ocserv de verdade no computador que roda o QEMU (tests/writer-os/ocserv.sh:
    certificado autoassinado, usuário e senha; o 2º pede também o código TOTP). O agente de teste cria a VPN pelo
    ekfrase-vpn.service, recebe `certificado` com a impressão (tem de ser a do certificado do ocserv), erra a senha,
    confia, liga (o NetworkManager com o cookie, o servidor e o certificado do passwd-file: o risco que o PLANO manda
    provar), confere o endereço do túnel, desliga e faz o segundo fator. O JSON do ocserv.sh vem de EKFRASE_QEMU_VPN."""
    cfg = os.environ.get('EKFRASE_QEMU_VPN')
    if not cfg or not os.path.exists(cfg):
        print('-- a VPN de empresa: sem EKFRASE_QEMU_VPN (o ocserv.sh não rodou); o teste fica de fora', flush=True)
        return
    with open(cfg, encoding='utf-8') as f:
        v = json.load(f)
    q = Qemu(imagem, pasta, secure=True, nome='vpn-empresa')
    q.vpn_empresa = v
    q.ligar()
    try:
        b = q.boot()
        for teste in ['os-idioma', 'os-uso', 'os-teclado', 'os-fuso']:
            if q.tela(teste, b, 240) is None:
                q.foto(f'sem-{teste}')
                ok(False, f'vpn empresa: o primeiro uso parou antes de {teste}')
                return
            q.tecla('ret')
        if q.tela('casca-criar-senha', b, 60) is None:
            ok(False, 'vpn empresa: a tela da senha não abriu')
            return
        q.digitar(SENHA)
        q.tecla('tab')
        q.digitar(SENHA)
        q.tecla('ret')
        for teste in ['casca-espelho', 'os-wifi']:
            if q.tela(teste, b, 60) is not None:
                q.tecla('ret')

        def linha(alvo, tempo):
            i = q.esperar(re.compile(rf'^vpn empresa (?:{alvo})( |$)'), b, tempo)
            return q.linhas()[i] if i is not None else 'sem resposta'

        l = linha('adicionar', 180)
        ok(l == 'vpn empresa adicionar ok', f'vpn empresa: o ekfrase-vpn.service criou a conexão do openconnect ({l})')
        l = linha('ligar', 90)
        ok(l == f'vpn empresa ligar certificado {v["pin"]}', f'vpn empresa: o certificado autoassinado volta com a impressão dele ({l}; a do ocserv: {v["pin"]})')
        l = linha('senha-errada', 90)
        ok(l == 'vpn empresa senha-errada senha', f'vpn empresa: a senha errada é "senha" ({l})')
        l = linha('confiar', 120)
        ok(l == 'vpn empresa confiar ok', f'vpn empresa: confiar no certificado liga (o NetworkManager com os segredos do passwd-file) ({l})')
        l = linha('ok|nao-ligada', 30)
        ok(l == 'vpn empresa ok', f'vpn empresa: o NetworkManager diz que a VPN está ligada ({l})')
        l = linha('ip', 10)
        ok(l.startswith('vpn empresa ip 192.168.99.'), f'vpn empresa: o túnel tem o endereço que o ocserv deu ({l})')
        l = linha('desligar', 60)
        ok(l == 'vpn empresa desligar ok', f'vpn empresa: desliga ({l})')
        l = linha('2fa-sem-codigo', 120)
        ok(l == 'vpn empresa 2fa-sem-codigo segundo-fator', f'vpn empresa: o servidor que pede código, sem o código, é "segundo-fator" ({l})')
        l = linha('2fa', 120)
        ok(l == 'vpn empresa 2fa ok', f'vpn empresa: com o código (TOTP) liga ({l})')
        q.esperar('nm fim', b, 60)
        time.sleep(1)
        # o que o openconnect, o nmcli e o NetworkManager disseram (para entender uma falha sem rodar de novo)
        for l in q.linhas()[b:]:
            if l.startswith('vpn empresa') or l.startswith('nm'):
                print('   ' + l, flush=True)
        q.foto('vpn-empresa')
    finally:
        q.desligar()


def linha_de(q, alvo, desde, tempo):
    i = q.esperar(alvo, desde, tempo)
    return (i, q.linhas()[i]) if i is not None else (None, 'sem resposta')


def contar_atualizacao(q, desde):
    """O que a casca, o serviço e a vigia da imagem de teste contaram (para o log do CI quando algo falha)."""
    for l in q.linhas()[desde:]:
        if l.startswith(('atualizacao', 'baixar ', 'lado ', 'diario ', 'erro', 'escrita ', 'kernel ', 'vigia ')):
            print('   ' + l, flush=True)


def esperar_pronta(q, srv, b, nome, parado=240, maximo=1500):
    """A casca procura sozinha (automáticas) uns 20 s depois de abrir, baixa ~560 MB, confere e o serviço grava a B.
    Espera ENQUANTO anda (uma linha nova na serial ou um byte novo saindo do "GitHub" do teste): parada por `parado` s,
    falha e conta o que houve; no máximo `maximo` s."""
    alvo = re.compile(r'^atualizacao (pronta|erro) ')
    inicio = ultimo = time.time()
    marca = (len(q.linhas()), srv.enviados)
    l = 'sem resposta'
    while True:
        ls = q.linhas()
        achou = next((x for x in ls[b:] if alvo.search(x)), None)
        if achou:
            l = achou
            break
        agora = (len(ls), srv.enviados)
        if agora != marca:
            marca, ultimo = agora, time.time()
        if q.proc.poll() is not None:
            l = 'o QEMU saiu'
            break
        if time.time() - ultimo > parado:
            l = f'sem resposta: nada andou por {parado} s'
            break
        if time.time() - inicio > maximo:
            l = f'sem resposta em {maximo} s'
            break
        time.sleep(2)
    livre = shutil.disk_usage(q.trab).free // G
    print(f'   o disco do computador que roda o QEMU tem {livre} GB livres; {int(time.time() - inicio)} s esperando', flush=True)
    for c in srv.contas[-8:]:
        print(f'   download {c["pedido"]} de {c["de"]}: {c["enviados"] // 1024} de {c["total"] // 1024} KB ({c["fim"]})', flush=True)
    if not ok(l == f'atualizacao pronta {srv.versao} -', f'{nome}: a casca baixou a {srv.versao}, conferiu o lacre e o serviço gravou na cópia de reserva ({l})'):
        contar_atualizacao(q, b)
        print(f'   pedidos ao "GitHub": {srv.pedidos[-8:]}', flush=True)
        return False
    return True


def teste_atualizar(imagem, pasta, srv):
    """ATUALIZAR (§4): liga pela A, a casca baixa a versão maior e o serviço a grava na B; reinicia e liga pela B, a casca
    confirma; reinicia de novo: continua na B (o grubenv diz ekfrase_atual=live-b). Com o Secure Boot ligado (o save_env
    do GRUB assinado do Debian tem de gravar o grubenv)."""
    q = Qemu(imagem, pasta, secure=True, nome='atualizar')
    q.atualizacoes = srv
    q.ligar()
    try:
        b = q.boot()
        ok(q.esperar('secureboot 1', b, 60) is not None, 'atualizar: com o Secure Boot LIGADO')
        _, l = linha_de(q, re.compile(r'^lado '), b, 60)
        ok(l == f'lado live {srv.de}', f'atualizar: o 1º boot é pela cópia A, a da imagem ({l})')
        if not esperar_pronta(q, srv, b, 'atualizar'):
            return
        ok(q.esperar('atualizacao chaves 1', b, 10) is not None, 'atualizar: a casca aprendeu a chave nova pelo aviso (a atualização é assinada por ela)')
        q.foto('pronta')
        # ---------- 2º boot: pela B ----------
        q.qmp('system_reset')
        b = q.boot(len(q.linhas()))
        _, l = linha_de(q, re.compile(r'^lado '), b, 60)
        ok(l == f'lado live-b {srv.versao}', f'atualizar: depois de reiniciar, ligou pela cópia B, a nova ({l})')
        ok(q.esperar('secureboot 1', b, 30) is not None, 'atualizar: a cópia B liga com o Secure Boot ligado')
        _, l = linha_de(q, re.compile(r'^atualizacao confianca '), b, 120)
        ok(l == 'atualizacao confianca 1', f'atualizar: o serviço root guardou o aviso de chave nova na partição de boot, e a casca o lê de lá ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao (confirmada|nao-confirmou|sem-confirmar) '), b, 300)
        ok(l == f'atualizacao confirmada live-b {srv.versao}', f'atualizar: a janela abriu e a casca confirmou a cópia nova ({l})')
        if q.tela('os-idioma', b, 120) is not None:
            q.foto('idioma-pela-b')
        # ---------- 3º boot: continua na B ----------
        time.sleep(3)
        q.qmp('system_reset')
        b = q.boot(len(q.linhas()))
        _, l = linha_de(q, re.compile(r'^lado '), b, 60)
        ok(l == f'lado live-b {srv.versao}', f'atualizar: confirmada, a B continua valendo no boot seguinte ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao boot '), b, 120)
        ok(l == f'atualizacao boot live-b {srv.versao} atual=live-b novo=- falhou=-', f'atualizar: o grubenv diz que a B é a atual ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao (em-dia|pronta|erro|disponivel) '), b, 240)
        ok(l == 'atualizacao em-dia - -', f'atualizar: na B, a casca está em dia (não instala a mesma de novo) ({l})')
    finally:
        if falhas:
            contar_atualizacao(q, 0)
        q.desligar()


def teste_voltar(imagem, pasta, srv):
    """A VOLTA (§4): como o teste_atualizar, mas a casca não confirma. O GRUB liga pela B duas vezes e, no 3º boot depois
    da atualização, volta sozinho para a A, anota ekfrase_falhou, e a casca conta (voltou) e não instala a mesma de novo."""
    q = Qemu(imagem, pasta, secure=True, nome='voltar')
    q.atualizacoes = srv
    q.nao_confirmar = True
    q.ligar()
    try:
        b = q.boot()
        if not esperar_pronta(q, srv, b, 'voltar'):
            return
        for vez in (1, 2):
            q.qmp('system_reset')
            b = q.boot(len(q.linhas()))
            _, l = linha_de(q, re.compile(r'^lado '), b, 60)
            ok(l == f'lado live-b {srv.versao}', f'voltar: {vez}ª tentativa pela cópia B ({l})')
            _, l = linha_de(q, re.compile(r'^atualizacao (confirmada|sem-confirmar|nao-confirmou) '), b, 300)
            ok(l == 'atualizacao sem-confirmar live-b', f'voltar: a casca de teste não confirma ({l})')
        q.qmp('system_reset')
        b = q.boot(len(q.linhas()))
        _, l = linha_de(q, re.compile(r'^lado '), b, 60)
        ok(l == f'lado live {srv.de}', f'voltar: no 3º boot depois da atualização, o GRUB voltou sozinho para a cópia A ({l})')
        ok(q.esperar('secureboot 1', b, 30) is not None, 'voltar: de volta na A, com o Secure Boot ligado')
        _, l = linha_de(q, re.compile(r'^atualizacao boot '), b, 120)
        ok(l == f'atualizacao boot live {srv.de} atual=live novo=- falhou=live-b', f'voltar: o grubenv anota a cópia que falhou ({l})')
        ok(q.esperar(f'atualizacao voltou {srv.versao} {srv.de}', b, 30) is not None, f'voltar: a casca conta "a {srv.versao} não ligou; voltei para a {srv.de}"')
        _, l = linha_de(q, re.compile(r'^atualizacao (em-dia|pronta|erro|disponivel) '), b, 240)
        ok(l == 'atualizacao em-dia - -', f'voltar: a que não ligou não é instalada de novo ({l})')
        if q.tela('os-idioma', b, 120) is not None:
            q.foto('idioma-de-volta-na-a')
    finally:
        if falhas:
            contar_atualizacao(q, 0)
        q.desligar()


def abrir_os_textos(q, b, nome):
    """O primeiro uso só com Enter e a senha nova: os textos ficam abertos (o cofre, que a passagem do U3 leva)."""
    for teste in ['os-idioma', 'os-uso', 'os-teclado', 'os-fuso']:
        if q.tela(teste, b, 240) is None:
            q.foto(f'sem-{teste}')
            ok(False, f'{nome}: a tela {teste} do primeiro uso não abriu')
            return False
        q.tecla('ret')
    if q.tela('casca-criar-senha', b, 60) is None:
        ok(False, f'{nome}: a tela da senha não abriu')
        return False
    q.digitar(SENHA)
    q.tecla('tab')
    q.digitar(SENHA)
    q.tecla('ret')
    for teste in ['casca-espelho', 'os-wifi']:
        if q.tela(teste, b, 60) is not None:
            q.tecla('ret')
    return True


def teste_app(imagem, pasta, srv):
    """SÓ O APP (U3, docs/ATUALIZACOES.md §8): o Release traz só o pacote do app, com a base desta imagem. A casca baixa
    ~o app.asar, o serviço root o põe na EKFR-BOOT (app/<v>/), e com 20 s sem tecla (a imagem de teste; 2 min na de
    verdade) e os textos abertos, o Writer fecha e o laço da sessão o abre de novo pelo app novo, SEM reiniciar: os
    textos abrem sem a senha (a passagem pelo chaveiro do kernel) e a casca confirma. Reinicia: o app novo continua."""
    q = Qemu(imagem, pasta, secure=True, nome='app')
    q.atualizacoes = srv
    q.ligar()
    try:
        b = q.boot()
        _, l = linha_de(q, re.compile(r'^atualizacao app '), b, 180)
        ok(l == 'atualizacao app imagem imagem novo=- falhou=-', f'app: o 1º boot abre o app da imagem ({l})')
        if not abrir_os_textos(q, b, 'app'):
            return
        if not esperar_pronta(q, srv, b, 'app'):
            return
        r, l = linha_de(q, re.compile(r'^reabrir '), b, 180)
        ok(l == 'reabrir parado', f'app: parado e com os textos abertos, o Writer reabre sozinho pelo app novo ({l})')
        if r is None:
            return
        ok(q.esperar('passagem guardada', r, 30) is not None, 'app: a senha e o lugar ficaram no chaveiro do kernel')
        ok(q.esperar('agente ligado', r, 120) is not None, 'app: a casca abriu de novo (outro processo)')
        _, l = linha_de(q, re.compile(r'^atualizacao app '), r, 120)
        ok(l == f'atualizacao app {srv.versao} tentando novo={srv.versao} falhou=-', f'app: abriu de novo pelo app {srv.versao}, em teste ({l})')
        _, l = linha_de(q, re.compile(r'^passagem (ok|falhou) '), r, 60)
        ok(l.startswith('passagem ok '), f'app: os textos abriram sem pedir a senha ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao app-(confirmado|nao-confirmou|sem-confirmar) '), r, 120)
        ok(l == f'atualizacao app-confirmado {srv.versao}', f'app: a janela abriu e a casca confirmou o app novo ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao (em-dia|pronta|erro|disponivel) '), r, 240)
        ok(l == 'atualizacao em-dia - -', f'app: aberto pelo app novo, a casca está em dia (não reabre de novo) ({l})')
        ok(sum(1 for x in q.linhas()[b:] if x.startswith('lado ')) == 1, 'app: sem reiniciar o computador (um boot só)')
        q.foto('app-novo')
        # ---------- reinicia: o app novo continua ----------
        time.sleep(3)
        q.qmp('system_reset')
        b = q.boot(len(q.linhas()))
        _, l = linha_de(q, re.compile(r'^atualizacao app '), b, 180)
        ok(l == f'atualizacao app {srv.versao} confirmado novo=- falhou=-', f'app: depois de reiniciar, abre pelo app {srv.versao} ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao (em-dia|pronta|erro|disponivel) '), b, 240)
        ok(l == 'atualizacao em-dia - -', f'app: com o app novo, a casca está em dia ({l})')
    finally:
        if falhas:
            contar_atualizacao(q, 0)
            for x in q.linhas():
                if x.startswith(('reabrir', 'passagem', 'agente ligado')):
                    print('   ' + x, flush=True)
        q.desligar()


def teste_app_cai(imagem, pasta, srv):
    """O APP NOVO QUE NÃO ABRE (U3): o pacote do app sai logo ao abrir. A sessão vê o Cage cair em menos de 15 s com o
    app em teste, pede a volta, o serviço root anota que falhou e põe o app da imagem; os textos abrem pela passagem e a
    casca conta que voltou e não baixa o mesmo app de novo."""
    q = Qemu(imagem, pasta, secure=True, nome='app-cai')
    q.atualizacoes = srv
    q.ligar()
    try:
        b = q.boot()
        if not abrir_os_textos(q, b, 'app-cai'):
            return
        if not esperar_pronta(q, srv, b, 'app-cai'):
            return
        r, l = linha_de(q, re.compile(r'^reabrir '), b, 180)
        ok(l == 'reabrir parado', f'app-cai: o Writer fechou para abrir pelo app novo ({l})')
        if r is None:
            return
        _, l = linha_de(q, re.compile(r'^atualizacao app '), r, 180)
        ok(l == f'atualizacao app imagem imagem novo=- falhou={srv.versao}', f'app-cai: o app {srv.versao} caiu ao abrir; o serviço o anotou e pôs o da imagem ({l})')
        ok(q.esperar(f'atualizacao voltou-app {srv.versao} {srv.de}', r, 30) is not None, f'app-cai: a casca conta "o app {srv.versao} não abriu; voltei para a {srv.de}"')
        _, l = linha_de(q, re.compile(r'^passagem (ok|falhou) '), r, 60)
        ok(l.startswith('passagem ok '), f'app-cai: os textos abriram sem pedir a senha, mesmo assim ({l})')
        _, l = linha_de(q, re.compile(r'^atualizacao (em-dia|pronta|erro|disponivel) '), r, 240)
        ok(l == 'atualizacao em-dia - -', f'app-cai: o app que não abriu não é baixado de novo ({l})')
        ok(sum(1 for x in q.linhas()[b:] if x.startswith('lado ')) == 1, 'app-cai: sem reiniciar o computador (um boot só)')
        q.foto('app-de-volta')
    finally:
        if falhas:
            contar_atualizacao(q, 0)
        q.desligar()


def teste_link_ext4(imagem, pasta):
    """O ACHADO 1 DA REVISÃO DE SEGURANÇA (W4, 25/11): na EKFRASE-DADOS ext4 (discos de 1 TB ou mais) o writer pode deixar um
    link, e o ekfrase-dados.sh (root) seguia "Ekfrase Writer" no chown: dava ao writer o ekfrase-atualizar.sh. Aqui a
    partição já vem ext4 com o link plantado (como quem tem o HD na mão): o boot tem de deixar a partição de fora
    (sem-dados nao-grava) e o script continuar do root."""
    q = Qemu(imagem, pasta, secure=False, nome='link-ext4')
    subprocess.run(['sgdisk', '-e', '-n', '2:0:+256M', '-t', '2:8300', '-c', '2:EKFRASE-DADOS', q.disco], check=True, stdout=subprocess.DEVNULL)
    raiz = os.path.join(q.trab, 'raiz-ext4')
    os.makedirs(raiz)
    os.symlink('/usr/lib/ekfrase/ekfrase-atualizar.sh', os.path.join(raiz, 'Ekfrase Writer'))
    ext4 = os.path.join(q.trab, 'dados-ext4.img')
    with open(ext4, 'wb') as f:
        f.truncate(256 * M)
    subprocess.run(['mkfs.ext4', '-q', '-F', '-L', 'EKFR-DADOS', '-d', raiz, '-E', 'root_owner=1000:1000', ext4], check=True, stdout=subprocess.DEVNULL)
    escrever_em(q.disco, particoes(q.disco)[2][0], ext4)
    os.remove(ext4)
    q.ligar()
    try:
        b = q.boot()
        i = q.esperar(re.compile(r'^dados '), b, 30)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok('"motivo":"nao-grava"' in l, f'link no ext4: a partição de dados fica de fora ({l})')
        i = q.esperar(re.compile(r'^dono-atualizar '), b, 30)
        l = q.linhas()[i] if i is not None else 'sem resposta'
        ok(l == 'dono-atualizar root', f'link no ext4: o ekfrase-atualizar.sh continua do root ({l})')
    finally:
        q.desligar()


def teste_sem_secure_boot(imagem, pasta):
    q = Qemu(imagem, pasta, secure=False, nome='sb-desligado')
    q.ligar()
    try:
        b = q.boot()
        ok(q.esperar(re.compile(r'^secureboot (0|\?)$'), b, 60) is not None, 'sem Secure Boot: o firmware diz desligado')
        if q.tela('os-idioma', b, 240) is not None:
            ok(True, 'sem Secure Boot: o app abre no primeiro uso')
            q.foto('idioma')
    finally:
        q.desligar()


def teste_gpu(imagem, pasta):
    """A PLACA DE VÍDEO (15/11/2026: a tela preta no notebook). O teste comum força o pixman (sem GPU) e não via que faltava
    o EGL do Mesa. Aqui a máquina tem GPU (virtio-vga-gl, virgl) e a sessão NÃO força o pixman: o Cage tem de abrir com o
    EGL do Mesa (libEGL_mesa carregada no processo dele), sem cair, e a casca tem de chegar no primeiro uso."""
    q = Qemu(imagem, pasta, secure=True, nome='gpu', gpu=True)
    q.ligar()
    try:
        q.fotos_do_boot()
        b = q.boot()
        ok(q.esperar('gpu pedido', b, 30) is not None, 'gpu: a imagem soube pelo fw_cfg que é o teste da placa de vídeo')
        if q.tela('os-idioma', b, 300) is not None:
            ok(True, 'gpu: o app abre no primeiro uso, desenhado pela placa de vídeo')
            q.foto('idioma')
        else:
            q.foto('sem-idioma')
        i = q.esperar(re.compile(r'^cage '), b, 120)
        ok(i is not None and q.linhas()[i] == 'cage egl-mesa', f'gpu: o Cage abriu com o EGL do Mesa ({q.linhas()[i] if i is not None else "sem resposta"})')
        i = q.esperar(re.compile(r'^renderer '), b, 10)
        ok(i is not None and q.linhas()[i] == 'renderer auto', f'gpu: sem cair para o pixman ({q.linhas()[i] if i is not None else "sem resposta"})')
        i = q.esperar(re.compile(r'^quedas '), b, 10)
        ok(i is not None and q.linhas()[i] == 'quedas 0', f'gpu: o Cage não caiu ({q.linhas()[i] if i is not None else "sem resposta"})')
        ok(q.esperar('diagnostico ok', b, 240) is not None, 'gpu: o diagnóstico foi gravado')
    finally:
        q.desligar()


def teste_disco_4k(disco, pasta):
    """O disco de setor 4096 que o Gravador montou (PLANO §6.1b, item 2): liga com Secure Boot e abre o app."""
    q = Qemu(None, pasta, secure=True, nome='disco-4k', disco_pronto=disco, setor=4096)
    q.ligar()
    try:
        b = q.boot()
        # Sem "a EKFRASE-DADOS monta": o ekfrase-dados.sh só age em disco USB (motivo "nao-usb"), e o disco de 4096
        # liga por NVMe (ver dispositivo_boot). A EKFRASE-DADOS em 4096 é conferida por tests/gravador/disco-virtual.ts.
        ok(q.esperar('secureboot 1', b, 30) is not None, 'disco 4096: com o Secure Boot LIGADO')
        if q.tela('os-idioma', b, 240) is not None:
            ok(True, 'disco 4096: o app abre no primeiro uso')
            q.foto('idioma')
        else:
            q.foto('sem-idioma')
    finally:
        q.desligar()


def testes_do_app(imagem, pasta):
    """Os dois de só o app (U3), cada um com o seu "GitHub" (o app bom e o que cai)."""
    for tipo, teste in (('bom', teste_app), ('cai', teste_app_cai)):
        try:
            srv = ServidorAtualizacao(imagem, app=tipo)
        except Exception as e:
            ok(False, f'o "GitHub" do teste de só o app ({tipo}): {e}')
            continue
        try:
            teste(imagem, pasta, srv)
        finally:
            srv.fechar()


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--imagem')
    a.add_argument('--prints', default='prints-writer-os')
    a.add_argument('--disco-4k', help='só o boot de um disco de setor 4096 já gravado pelo Gravador')
    a.add_argument('--gpu', action='store_true', help='só o teste da placa de vídeo (virtio-vga-gl; rodar com xvfb-run)')
    a.add_argument('--so-instalar', action='store_true', help='só o teste de instalar no computador (PLANO §8c)')
    a.add_argument('--so-apagar', action='store_true', help='só o teste de apagar o 2º disco inteiro e ligar por ele (W3f)')
    a.add_argument('--so-atualizar', action='store_true', help='só os testes das atualizações (atualizar e voltar; U1)')
    a.add_argument('--so-app', action='store_true', help='só os testes de atualizar só o app (U3)')
    a.add_argument('--so-vpn', action='store_true', help='só o teste da VPN de empresa (W5a; precisa do EKFRASE_QEMU_VPN do ocserv.sh)')
    args = a.parse_args()
    srv = None
    if args.imagem and not args.gpu and not args.disco_4k and not args.so_apagar and not args.so_vpn and not args.so_app:
        try:
            srv = ServidorAtualizacao(args.imagem)
        except Exception as e:
            ok(False, f'o "GitHub" do teste das atualizações: {e}')
    if args.gpu:
        teste_gpu(args.imagem, args.prints)
    elif args.disco_4k:
        teste_disco_4k(args.disco_4k, args.prints)
    elif args.so_instalar:
        teste_instalar(args.imagem, args.prints, srv)
    elif args.so_apagar:
        teste_apagar(args.imagem, args.prints)
    elif args.so_vpn:
        teste_vpn_empresa(args.imagem, args.prints)
    elif args.so_atualizar:
        if srv:
            teste_atualizar(args.imagem, args.prints, srv)
            teste_voltar(args.imagem, args.prints, srv)
        testes_do_app(args.imagem, args.prints)
    elif args.so_app:
        testes_do_app(args.imagem, args.prints)
    else:
        teste_completo(args.imagem, args.prints)
        # logo depois do completo: é o risco novo (W5a), e o resultado sai cedo no log
        teste_vpn_empresa(args.imagem, args.prints)
        teste_instalar(args.imagem, args.prints, srv)
        teste_apagar(args.imagem, args.prints)
        if srv:
            teste_atualizar(args.imagem, args.prints, srv)
            teste_voltar(args.imagem, args.prints, srv)
        testes_do_app(args.imagem, args.prints)
        teste_link_ext4(args.imagem, args.prints)
        teste_sem_secure_boot(args.imagem, args.prints)
    if srv:
        srv.fechar()
    print()
    if falhas:
        print(f'{len(falhas)} falha(s):')
        for f in falhas:
            print(f'  - {f}')
        sys.exit(1)
    print('Writer OS no QEMU: tudo certo.')


if __name__ == '__main__':
    main()
