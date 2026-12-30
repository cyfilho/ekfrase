// SPDX-License-Identifier: MPL-2.0
/*
 * ekfrase-numlock: o Num Lock de cada sessão do Writer OS (ligado, pedido do Alcy em 18/11/2026; desligado nos notebooks
 * sem teclado numérico separado, 30/12/2026).
 *
 * POR QUE NEM SEMPRE LIGADO: nos notebooks pequenos o teclado numérico mora DENTRO das letras (U I O J K L M) e é o
 * próprio firmware que troca a letra pelo número quando a luz do Num Lock acende (o ASUS S400CA do Alcy: tudo saía
 * trocado, e só com o Fn preso saía a letra). O Linux não sabe se o teclado tem a parte numérica separada (todo
 * teclado interno diz que tem todas as teclas), então a pista é a largura da tela embutida, que o EDID dela conta:
 * abaixo de 33 cm (até 14 polegadas) não cabe um teclado numérico. A pessoa pode escolher no menu ("Num Lock"), e a
 * escolha vem na 3ª palavra do aviso da casca: auto, ligado ou desligado.
 *
 * O Cage não tem opção de Num Lock e começa cada sessão com ele desligado. Quando a casca avisa que a
 * janela apareceu (/run/ekfrase/sessao/pronta → ekfrase-numlock.path → ekfrase-numlock.service, root),
 * este programa:
 *   1. cria um teclado virtual por uinput ("Ekfrase Num Lock");
 *   2. espera o Cage abrir esse teclado (um processo "cage" com o /dev/input/eventN dele aberto). O Cage
 *      junta todos os teclados com o mesmo mapa num grupo do wlroots, e o grupo divide entre todos as
 *      travas (Num Lock, Caps Lock): apertar o Num Lock no virtual liga o do teclado de verdade;
 *   3. aperta e solta o Num Lock, confere a luz do Num Lock dos teclados de verdade (EVIOCGLED), aperta mais uma vez se
 *      ela ficou ao contrário do que se quer, e some com o teclado virtual.
 * Para ficar DESLIGADO, só faz isso se a luz estiver acesa (o firmware pode ter ligado o computador com ela acesa, e é
 * a luz que troca as letras).
 * Não lê tecla nenhuma: só escreve a dele e pergunta ao kernel o estado das luzes.
 *
 * Sai sempre com 0 (o Writer segue sem o Num Lock se algo faltar) e conta o que houve no journal e em
 * /run/ekfrase/sessao/numlock: "ligado", "desligado", "ao-contrario" (a luz não obedeceu), "sem-teclado" (nenhum teclado com luzes), "sem-cage"
 * (o Cage não abriu o teclado virtual a tempo) ou "sem-uinput". O relato do teste (QEMU) lê esse arquivo.
 */
#include <dirent.h>
#include <fcntl.h>
#include <linux/input.h>
#include <linux/uinput.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <time.h>
#include <unistd.h>

#define ESTADO "/run/ekfrase/sessao/numlock"
#define AVISO "/run/ekfrase/sessao/pronta"
/* a tela embutida mais estreita (em cm) dos notebooks com teclado numérico separado (os de 15,6 polegadas têm 34) */
#define LARGURA_COM_NUMERICO 33

static void contar(const char *estado, int antes) {
  printf("ekfrase-numlock: %s (antes: %d)\n", estado, antes);
  fflush(stdout);
  /* a pasta é do usuário writer: um arquivo novo, nunca o que (ou o link que) já estivesse ali */
  unlink(ESTADO ".tmp");
  int fd = open(ESTADO ".tmp", O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0644);
  if (fd < 0) return;
  FILE *f = fdopen(fd, "w");
  if (!f) {
    close(fd);
    return;
  }
  fprintf(f, "%s\n", estado);
  if (fclose(f) == 0 && rename(ESTADO ".tmp", ESTADO) != 0) unlink(ESTADO ".tmp");
}

static void dormir(long ms) {
  struct timespec t = {ms / 1000, (ms % 1000) * 1000000L};
  nanosleep(&t, NULL);
}

static int emitir(int fd, unsigned short tipo, unsigned short codigo, int valor) {
  struct input_event ev;
  memset(&ev, 0, sizeof ev);
  ev.type = tipo;
  ev.code = codigo;
  ev.value = valor;
  return write(fd, &ev, sizeof ev) == (ssize_t)sizeof ev ? 0 : -1;
}

/* O nó eventN do teclado virtual (/sys/devices/virtual/input/<sysname>/eventN). */
static int achar_no(int fd, char *no, size_t tam) {
  char sys[64] = "";
  if (ioctl(fd, UI_GET_SYSNAME(sizeof sys), sys) < 0) return -1;
  sys[sizeof sys - 1] = 0;
  char pasta[128];
  snprintf(pasta, sizeof pasta, "/sys/devices/virtual/input/%.63s", sys);
  DIR *d = opendir(pasta);
  if (!d) return -1;
  int achou = -1;
  struct dirent *e;
  while ((e = readdir(d))) {
    if (strncmp(e->d_name, "event", 5) == 0) {
      snprintf(no, tam, "%.31s", e->d_name);
      achou = 0;
      break;
    }
  }
  closedir(d);
  return achou;
}

/* O Cage (pelo logind) já abriu /dev/input/<no>? Um processo "cage" com esse arquivo entre os abertos. */
static int cage_abriu(const char *no) {
  char alvo[64];
  snprintf(alvo, sizeof alvo, "/dev/input/%.31s", no);
  DIR *proc = opendir("/proc");
  if (!proc) return 0;
  int achou = 0;
  struct dirent *p;
  while (!achou && (p = readdir(proc))) {
    if (p->d_name[0] < '0' || p->d_name[0] > '9') continue;
    char caminho[64], nome[32] = "";
    snprintf(caminho, sizeof caminho, "/proc/%.20s/comm", p->d_name);
    FILE *c = fopen(caminho, "r");
    if (!c) continue;
    char *lido = fgets(nome, sizeof nome, c);
    fclose(c);
    if (!lido || strcmp(nome, "cage\n") != 0) continue;
    snprintf(caminho, sizeof caminho, "/proc/%.20s/fd", p->d_name);
    DIR *fds = opendir(caminho);
    if (!fds) continue;
    struct dirent *f;
    while ((f = readdir(fds))) {
      char link[128], destino[128];
      snprintf(link, sizeof link, "%s/%.40s", caminho, f->d_name);
      ssize_t n = readlink(link, destino, sizeof destino - 1);
      if (n <= 0) continue;
      destino[n] = 0;
      if (strcmp(destino, alvo) == 0) {
        achou = 1;
        break;
      }
    }
    closedir(fds);
  }
  closedir(proc);
  return achou;
}

/* A luz do Num Lock dos teclados de verdade (os /dev/input/event* com luzes, menos o virtual):
 * 1 = alguma acesa, 0 = todas apagadas, -1 = nenhum teclado com luzes. */
static int luz_dos_teclados(const char *meu) {
  DIR *d = opendir("/dev/input");
  if (!d) return -1;
  int r = -1;
  struct dirent *e;
  while ((e = readdir(d))) {
    if (strncmp(e->d_name, "event", 5) != 0 || strcmp(e->d_name, meu) == 0) continue;
    char caminho[64];
    snprintf(caminho, sizeof caminho, "/dev/input/%.40s", e->d_name);
    int f = open(caminho, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    if (f < 0) continue;
    unsigned char tipos[(EV_MAX + 8) / 8];
    unsigned char luzes[(LED_MAX + 8) / 8];
    memset(tipos, 0, sizeof tipos);
    memset(luzes, 0, sizeof luzes);
    if (ioctl(f, EVIOCGBIT(0, sizeof tipos), tipos) >= 0 && (tipos[EV_LED / 8] & (1 << (EV_LED % 8))) && ioctl(f, EVIOCGLED(sizeof luzes), luzes) >= 0) {
      if (luzes[LED_NUML / 8] & (1 << (LED_NUML % 8))) r = 1;
      else if (r < 0) r = 0;
    }
    close(f);
  }
  closedir(d);
  return r;
}

/* O aviso da casca, inteiro. O arquivo é do usuário writer: nada de seguir link nem de esperar num FIFO. Vazio = a casca
 * está regravando agora: olha de novo por meio segundo. */
static void ler_aviso(char *b, size_t max) {
  b[0] = 0;
  for (int i = 0; i < 10 && !b[0]; i++) {
    if (i) dormir(50);
    int f = open(AVISO, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    if (f < 0) return;
    ssize_t n = read(f, b, max - 1);
    close(f);
    b[n > 0 ? n : 0] = 0;
  }
}

/* A escolha da pessoa, na 3ª palavra do aviso ("<pid> <hora> <escolha> [mudou]"); só estas palavras valem.
 * 1 = ligado, 0 = desligado, -1 = automático. *mudou: a pessoa trocou no menu, com a sessão já aberta. */
static int ler_escolha(const char *b, int *mudou) {
  *mudou = 0;
  char escolha[16] = "", resto[16] = "";
  if (sscanf(b, "%*20s %*20s %15s %15s", escolha, resto) < 1) return -1;
  *mudou = strcmp(resto, "mudou") == 0;
  return strcmp(escolha, "ligado") == 0 ? 1 : strcmp(escolha, "desligado") == 0 ? 0 : -1;
}

/* A largura em cm da tela embutida (eDP, LVDS ou DSI), pelo EDID dela. -1 = não há tela embutida (computador de mesa);
 * 0 = há, e não diz a largura. */
static int largura_da_tela(void) {
  DIR *d = opendir("/sys/class/drm");
  if (!d) return -1;
  int r = -1;
  struct dirent *e;
  while ((e = readdir(d))) {
    if (!strstr(e->d_name, "-eDP-") && !strstr(e->d_name, "-LVDS-") && !strstr(e->d_name, "-DSI-")) continue;
    char caminho[320];
    snprintf(caminho, sizeof caminho, "/sys/class/drm/%s/status", e->d_name);
    FILE *s = fopen(caminho, "r");
    char estado[24] = "";
    if (s) {
      if (!fgets(estado, sizeof estado, s)) estado[0] = 0;
      fclose(s);
    }
    if (strncmp(estado, "connected", 9) != 0) continue;
    if (r < 0) r = 0;
    snprintf(caminho, sizeof caminho, "/sys/class/drm/%s/edid", e->d_name);
    FILE *f = fopen(caminho, "rb");
    if (!f) continue;
    unsigned char edid[128];
    if (fread(edid, 1, sizeof edid, f) == sizeof edid && edid[0] == 0x00 && edid[1] == 0xff && edid[21] > r) r = edid[21];
    fclose(f);
  }
  closedir(d);
  return r;
}

static int acertar(const char *aviso) {
  int mudou = 0;
  int escolha = ler_escolha(aviso, &mudou);
  int largura = largura_da_tela();
  int quero = escolha >= 0 ? escolha : largura < 0 || largura >= LARGURA_COM_NUMERICO;
  int luz = luz_dos_teclados("");
  printf("ekfrase-numlock: quero %s (escolha: %s; tela embutida: %d cm; luz: %d)\n", quero ? "ligado" : "desligado",
         escolha < 0 ? "auto" : escolha ? "ligado" : "desligado", largura, luz);
  /* desligado e a luz já apagada: não há o que fazer. Ligado: no começo da sessão o Cage está sempre com ele
   * desligado, mesmo que a luz tenha ficado acesa do firmware, então aperta; depois (mudou), a luz diz a verdade. */
  if (!quero && luz != 1) {
    contar("desligado", luz);
    return 0;
  }
  if (quero && mudou && luz == 1) {
    contar("ligado", luz);
    return 0;
  }

  int fd = open("/dev/uinput", O_WRONLY | O_NONBLOCK | O_CLOEXEC);
  if (fd < 0) {
    contar("sem-uinput", -1);
    return 0;
  }
  /* um teclado comum (as teclas de 1 a 127): é o que o udev e o libinput tratam como teclado */
  int falhou = ioctl(fd, UI_SET_EVBIT, EV_KEY) < 0;
  for (int k = 1; k < 128 && !falhou; k++) falhou = ioctl(fd, UI_SET_KEYBIT, k) < 0;
  struct uinput_setup u;
  memset(&u, 0, sizeof u);
  u.id.bustype = BUS_VIRTUAL;
  u.id.vendor = 0x454b; /* "EK" */
  u.id.product = 0x0001;
  u.id.version = 1;
  snprintf(u.name, UINPUT_MAX_NAME_SIZE, "Ekfrase Num Lock");
  if (!falhou) falhou = ioctl(fd, UI_DEV_SETUP, &u) < 0 || ioctl(fd, UI_DEV_CREATE) < 0;
  if (falhou) {
    contar("sem-uinput", -1);
    close(fd);
    return 0;
  }

  /* até 20 s para o Cage abrir o teclado novo (o QEMU do CI, sem KVM, é lento) */
  char no[32] = "";
  int pronto = 0;
  for (int i = 0; i < 200 && !pronto; i++) {
    dormir(100);
    if (!no[0]) achar_no(fd, no, sizeof no);
    pronto = no[0] && cage_abriu(no);
  }
  if (!pronto) {
    contar("sem-cage", -1);
    ioctl(fd, UI_DEV_DESTROY);
    close(fd);
    return 0;
  }
  dormir(300); /* o wlroots põe o teclado no grupo logo depois de abrir */

  int antes = luz_dos_teclados(no);
  int ok = 1;
  int depois = -1;
  /* até duas vezes: com a luz acesa do firmware e o Cage desligado, a 1ª liga o Cage e a 2ª apaga os dois */
  for (int vez = 0; vez < 2 && ok; vez++) {
    ok = emitir(fd, EV_KEY, KEY_NUMLOCK, 1) == 0 && emitir(fd, EV_SYN, SYN_REPORT, 0) == 0;
    dormir(40);
    ok = emitir(fd, EV_KEY, KEY_NUMLOCK, 0) == 0 && emitir(fd, EV_SYN, SYN_REPORT, 0) == 0 && ok;
    /* a luz do Num Lock que o Cage muda em todos os teclados do grupo (até 2 s) */
    for (int i = 0; i < 20; i++) {
      dormir(100);
      depois = luz_dos_teclados(no);
      if (depois == quero) break;
    }
    if (depois == quero || depois < 0) break;
  }
  contar(!ok ? "sem-uinput" : depois < 0 ? "sem-teclado" : depois != quero ? "ao-contrario" : quero ? "ligado" : "desligado", antes);
  dormir(200);
  ioctl(fd, UI_DEV_DESTROY);
  close(fd);
  return 0;
}

int main(void) {
  char aviso[96], agora[96];
  ler_aviso(aviso, sizeof aviso);
  /* o systemd não chama de novo por um aviso que chega com este programa ainda rodando: ele mesmo confere no fim */
  for (int vez = 0; vez < 5; vez++) {
    acertar(aviso);
    ler_aviso(agora, sizeof agora);
    if (strcmp(agora, aviso) == 0) break;
    memcpy(aviso, agora, sizeof aviso);
  }
  return 0;
}
