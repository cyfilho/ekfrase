// SPDX-License-Identifier: MPL-2.0

/**
 * Minha conta Ekfrase (`/conta`; `/conta/inventario` desce direto ao inventário). A conta é
 * opcional (passear, ler e baixar não pedem); ela dá:
 * - o PERSONAGEM do modo jogo (pele, cabelo, penteado, chapéu, roupa, calça, capa, traje, barba,
 *   óculos), com a prévia andando;
 * - a FOTO de perfil (enviada e reduzida a 256 px aqui mesmo, ou o rosto do personagem);
 * - o INVENTÁRIO, por seções (a primeira é Livros);
 * - os APPS ligados à conta (uma conta só para todo o Ekfrase).
 */
import { BarraDaSenha, ChavesDaConta, ConfirmarEmail, FormConta, PluginsDaConta, RedeEAparelhos, acervo, chaves, ponte, textoDoErro, useConta, type Avatar, type Livro } from '@ekfrase/interface';
import type { Tradutor } from '@ekfrase/nucleo';
import { useEffect, useRef, useState } from 'preact/hooks';
import { tentar } from '@ekfrase/interface/tentar.ts';
import { useMeusLivros } from './biblioteca';
import { exemploDaRede } from './exemplo-rede';
import { TORRES } from './mundo';
import { QH, QW, quadros, roupaDoAvatar } from './pessoas';

type T = Tradutor['t'];

const PELES = ['#f6d3b3', '#eebd94', '#d9a37e', '#c98e66', '#a8714c', '#7a4e32', '#5a3622'];
const CABELOS = ['#1c1410', '#2a1a14', '#5a3520', '#8a5a2b', '#c9a24a', '#e8d08a', '#8a8a8a', '#e6e1d6', '#9b3442', '#2f6f8f'];
const TECIDOS = ['#2f6f8f', '#8f3a2a', '#2f5d50', '#4a3f73', '#9b3442', '#d9a441', '#3a3440', '#6b4a2b', '#e8dcc0', '#1d3d33'];
const PENTEADOS = ['curto', 'longo', 'coque', 'cacheado', 'raspado'] as const;
const CHAPEUS = ['nenhum', 'capuz', 'bruxo', 'boina'] as const;
const TRAJES = ['tunica', 'vestido'] as const;

const PADRAO: Avatar = { pele: '#eebd94', cabelo: '#5a3520', roupa: '#2f6f8f', calca: '#4a3a2e', capa: '#8f3a2a', penteado: 'curto', chapeu: 'nenhum', traje: 'tunica' };

/** O personagem andando (as quatro direções, uma de cada vez). */
function Previa({ avatar, escala = 4 }: { avatar: Avatar; escala?: number }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const q = quadros(roupaDoAvatar(avatar), false);
    const c = tela.current!.getContext('2d')!;
    c.imageSmoothingEnabled = false;
    let n = 0;
    const passo = () => {
      const dir = [0, 2, 3, 1][Math.floor(n / 12) % 4]!;
      c.clearRect(0, 0, QW * escala, QH * escala);
      c.drawImage(q[dir]![1 + (n % 4)]!, 0, 0, QW * escala, QH * escala);
      n++;
    };
    passo();
    const id = setInterval(passo, 160);
    return () => clearInterval(id);
  }, [JSON.stringify(avatar), escala]);
  return <canvas ref={tela} class="previa-personagem" width={QW * escala} height={QH * escala} aria-hidden="true" />;
}

/** O rosto do personagem, numa moldura de 256 px (para usar como foto). */
function rostoDoPersonagem(avatar: Avatar): string {
  const q = quadros(roupaDoAvatar(avatar), false)[0]![0]!;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#e8e2cf';
  x.fillRect(0, 0, 256, 256);
  x.imageSmoothingEnabled = false;
  // a cabeça e os ombros (a parte de cima do quadro de 32 × 48: a cabeça ocupa as fileiras 2 a 23)
  x.drawImage(q, 4, 1, 24, 24, 0, 16, 256, 256);
  return c.toDataURL('image/png');
}

/** Lê a imagem escolhida, corta no quadrado do meio e reduz a 256 px (jpeg). */
async function reduzirFoto(arq: File): Promise<string> {
  const img = await createImageBitmap(arq);
  const lado = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  c.getContext('2d')!.drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 256, 256);
  img.close();
  return c.toDataURL('image/jpeg', 0.85);
}

function Cores({ rotulo, cores, valor, mudar, nenhuma }: { rotulo: string; cores: readonly string[]; valor: string | undefined; mudar: (c: string | undefined) => void; nenhuma?: string }) {
  return (
    <fieldset class="cores">
      <legend>{rotulo}</legend>
      {nenhuma && (
        <button type="button" class="amostra nenhuma" aria-pressed={!valor} title={nenhuma} aria-label={nenhuma} onClick={() => mudar(undefined)}>
          ∅
        </button>
      )}
      {cores.map((c) => (
        <button key={c} type="button" class="amostra" style={{ background: c }} aria-pressed={valor === c} aria-label={c} onClick={() => mudar(c)} />
      ))}
    </fieldset>
  );
}

function Opcoes<V extends string>({ rotulo, opcoes, valor, mudar, t, base }: { rotulo: string; opcoes: readonly V[]; valor: V | undefined; mudar: (v: V) => void; t: T; base: string }) {
  return (
    <fieldset class="opcoes">
      <legend>{rotulo}</legend>
      {opcoes.map((o) => (
        <button key={o} type="button" class="chip" aria-pressed={valor === o} onClick={() => mudar(o)}>
          {t(`${base}.${o}`)}
        </button>
      ))}
    </fieldset>
  );
}

function Personagem({ t }: { t: T }) {
  const [avatar, setAvatar] = useState<Avatar | null>(null);
  const [foto, setFoto] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    void ponte.verPerfil(true).then((p) => {
      setAvatar(p?.avatar ?? PADRAO);
      setFoto(p?.foto ?? null);
    });
  }, []);
  if (!avatar) return <p class="dica">{t('nucleo.carregando')}</p>;
  const muda = (d: { [K in keyof Avatar]?: Avatar[K] | undefined }) => {
    const novo: Record<string, unknown> = { ...avatar, ...d };
    for (const k of Object.keys(novo)) if (novo[k] === undefined) delete novo[k];
    setAvatar(novo as Avatar);
    setAviso('');
  };
  const salvar = async (d: { avatar?: Avatar; foto?: string | null }, ok: string) => {
    setOcupado(true);
    const r = await ponte.salvarPerfil(d);
    setOcupado(false);
    if (r.ok) {
      setFoto(r.foto);
      setAviso(t(ok));
    } else setAviso(t(r.erro === 'grande' ? 'castelo.conta.foto.grande' : r.erro === 'imagem' ? 'castelo.conta.foto.imagem' : 'nucleo.erro.servidor'));
  };
  return (
    <>
      <section class="painel conta-secao">
        <h2>{t('castelo.conta.personagem')}</h2>
        <p class="dica">{t('castelo.conta.personagem.texto')}</p>
        <div class="editor-personagem">
          <div class="palco-previa">
            <Previa avatar={avatar} />
          </div>
          <div class="escolhas">
            <Cores rotulo={t('castelo.conta.pele')} cores={PELES} valor={avatar.pele} mudar={(c) => muda({ pele: c })} />
            <Opcoes rotulo={t('castelo.conta.penteado')} opcoes={PENTEADOS} valor={avatar.penteado} mudar={(v) => muda({ penteado: v })} t={t} base="castelo.conta.penteado" />
            <Cores rotulo={t('castelo.conta.cabelo')} cores={CABELOS} valor={avatar.cabelo} mudar={(c) => muda({ cabelo: c })} />
            <Opcoes rotulo={t('castelo.conta.chapeu')} opcoes={CHAPEUS} valor={avatar.chapeu} mudar={(v) => muda({ chapeu: v })} t={t} base="castelo.conta.chapeu" />
            <Opcoes rotulo={t('castelo.conta.traje')} opcoes={TRAJES} valor={avatar.traje} mudar={(v) => muda({ traje: v })} t={t} base="castelo.conta.traje" />
            <Cores rotulo={t('castelo.conta.roupa')} cores={TECIDOS} valor={avatar.roupa} mudar={(c) => muda({ roupa: c })} />
            <Cores rotulo={t('castelo.conta.calca')} cores={TECIDOS} valor={avatar.calca} mudar={(c) => muda({ calca: c })} />
            <Cores rotulo={t('castelo.conta.capa')} cores={TECIDOS} valor={avatar.capa} mudar={(c) => muda({ capa: c })} nenhuma={t('castelo.conta.capa.sem')} />
            <div class="marcas">
              <label class="marcar">
                <input type="checkbox" checked={Boolean(avatar.barba)} onChange={(e) => muda({ barba: e.currentTarget.checked || undefined })} />
                {t('castelo.conta.barba')}
              </label>
              <label class="marcar">
                <input type="checkbox" checked={Boolean(avatar.oculos)} onChange={(e) => muda({ oculos: e.currentTarget.checked || undefined })} />
                {t('castelo.conta.oculos')}
              </label>
            </div>
          </div>
        </div>
        <div class="acoes">
          <button type="button" class="botao principal" disabled={ocupado} onClick={() => void salvar({ avatar }, 'castelo.conta.salvo')}>
            {t('castelo.conta.salvar')}
          </button>
        </div>
      </section>

      <section class="painel conta-secao">
        <h2>{t('castelo.conta.foto')}</h2>
        <div class="foto-linha">
          {foto ? <img class="ekf-foto grande" src={foto} alt="" /> : <span class="ekf-foto grande vazia" aria-hidden="true" />}
          <div class="acoes">
            <label class="botao">
              {t('castelo.conta.foto.enviar')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                class="so-leitor"
                onChange={async (e) => {
                  const arq = e.currentTarget.files?.[0];
                  if (!arq) return;
                  try {
                    await salvar({ foto: await reduzirFoto(arq) }, 'castelo.conta.foto.salva');
                  } catch {
                    setAviso(t('castelo.conta.foto.imagem'));
                  }
                }}
              />
            </label>
            <button type="button" class="botao" disabled={ocupado} onClick={() => void salvar({ avatar, foto: rostoDoPersonagem(avatar) }, 'castelo.conta.foto.salva')}>
              {t('castelo.conta.foto.personagem')}
            </button>
            {foto && (
              <button type="button" class="botao" disabled={ocupado} onClick={() => void salvar({ foto: null }, 'castelo.conta.foto.tirada')}>
                {t('castelo.conta.foto.tirar')}
              </button>
            )}
          </div>
        </div>
      </section>
      {aviso && (
        <p class="aviso-ok" role="status">
          {aviso}
        </p>
      )}
    </>
  );
}

function Inventario({ t }: { t: T }) {
  const [livros, setLivros] = useState<Livro[] | null>(null);
  const meus = useMeusLivros();
  useEffect(() => void acervo.carregarCatalogo().then(setLivros), []);
  const lista = (livros ?? []).filter((l) => meus?.has(l.id));
  return (
    <section class="painel conta-secao" id="inventario">
      <h2>{t('nucleo.inventario.titulo')}</h2>
      <h3>{t('castelo.inventario.livros')}</h3>
      {meus === null || livros === null ? (
        <p class="dica">{t('nucleo.carregando')}</p>
      ) : lista.length === 0 ? (
        <p class="dica">{t('castelo.inventario.vazio')}</p>
      ) : (
        <ul class="inventario-livros">
          {lista.map((l) => (
            <li key={l.id}>
              <strong>{l.titulo}</strong> <small>{l.autor}</small>
              <div class="acoes">
                <a class="botao pequeno principal" href={`/biblioteca/app/ler/${l.id}`}>
                  {t('biblioteca.continuar')}
                </a>
                <button
                  type="button"
                  class="botao pequeno"
                  onClick={() => confirm(t('biblioteca.inventario.tirar.confirmar', { titulo: l.titulo })) && void ponte.tirarDoInventario('livros', l.id)}
                >
                  {t('biblioteca.inventario.tirar')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <a class="link-abaixo" href="/biblioteca/">
        {t('castelo.biblioteca.abrir')}
      </a>
    </section>
  );
}

function Apps({ t, escolas }: { t: T; escolas: string[] }) {
  const texto = (id: string) => {
    if (id === 'vernakula') return escolas.length ? t('castelo.conta.apps.escolas', { escolas: escolas.join(', ') }) : t('castelo.conta.apps.vernakula');
    return t(`castelo.conta.apps.${id === 'biblioteca' ? 'biblioteca' : 'livre'}`);
  };
  return (
    <section class="painel conta-secao">
      <h2>{t('castelo.conta.apps')}</h2>
      <p class="dica">{t('castelo.conta.apps.texto')}</p>
      <ul class="apps-ligados">
        {TORRES.map((x) => (
          <li key={x.id}>
            <span class="faixa" style={{ background: x.bandeira }} aria-hidden="true" />
            <div>
              <strong>{t(`castelo.lugar.${x.id}.nome`)}</strong>
              <small>{x.estado === 'aberta' ? texto(x.id) : t('castelo.estado.obras')}</small>
            </div>
            {x.estado === 'aberta' && (
              <a class="botao pequeno" href={`/${x.id}/`}>
                {t('castelo.lugares.entrar')}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

const ERROS_EXCLUIR = ['senha_atual', 'confirmacao', 'ultimo_admin', 'unica_equipe', 'bloqueado', 'rede'];

/** Excluir a própria conta (como no Persis): senha + escrever EXCLUIR; 7 dias para se arrepender. */
function ExcluirConta({ t, aoExcluir }: { t: T; aoExcluir: (ate: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState('');
  const [palavra, setPalavra] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<number | null>(null);
  const enviar = async (e: Event) => {
    e.preventDefault();
    setOcupado(true);
    setErro('');
    // a senha não vai à ponte: vai a prova dela (a chave de entrar; a senha só na conta de antes)
    const prova = await tentar(() => chaves.provaDaSenha(senha, { aoProgredir: setProgresso }));
    setProgresso(null);
    const r = prova.ok ? await ponte.excluirConta(prova.campos, palavra) : prova;
    setOcupado(false);
    if (r.ok) aoExcluir(r.ate);
    // os da exclusão têm texto do castelo; os das chaves (a prova da senha), o texto comum da conta
    else setErro(ERROS_EXCLUIR.includes(r.erro) ? t(`castelo.conta.excluir.erro.${r.erro}`) : textoDoErro(t, r.erro, r));
  };
  return (
    <section class="painel conta-secao">
      <h2>{t('castelo.conta.excluir.titulo')}</h2>
      <p class="dica">{t('castelo.conta.excluir.texto')}</p>
      {!aberto ? (
        <button type="button" class="botao" onClick={() => setAberto(true)}>
          {t('castelo.conta.excluir.botao')}
        </button>
      ) : (
        <form class="ekf-form" onSubmit={enviar}>
          <label>
            <span>{t('castelo.conta.excluir.senha')}</span>
            <input type="password" autoComplete="current-password" required value={senha} onInput={(e) => setSenha(e.currentTarget.value)} />
          </label>
          <label>
            <span>{t('castelo.conta.excluir.confirmar')}</span>
            <input type="text" autoComplete="off" required value={palavra} onInput={(e) => setPalavra(e.currentTarget.value)} />
          </label>
          <BarraDaSenha t={t} fracao={progresso} />
          {erro && (
            <p class="ekf-erro" role="alert">
              {erro}
            </p>
          )}
          <div class="ekf-linha">
            <button type="submit" class="botao principal" disabled={ocupado} aria-busy={ocupado}>
              {t('castelo.conta.excluir.enviar')}
            </button>
            <button type="button" class="botao" onClick={() => (setAberto(false), setSenha(''), setPalavra(''), setErro(''))}>
              {t('castelo.conta.excluir.voltar')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function PaginaConta({ t, idioma, inventario }: { t: T; idioma: string; inventario: boolean }) {
  const { conta, carregando, semServidor } = useConta();
  const [excluida, setExcluida] = useState('');
  useEffect(() => {
    if (inventario && conta) setTimeout(() => document.getElementById('inventario')?.scrollIntoView({ block: 'start' }), 300);
  }, [inventario, conta?.id]);
  return (
    <main class="portal conta-ekfrase">
      <h1>{t('nucleo.conta.ekfrase.link')}</h1>
      <p class="lema">{t('nucleo.conta.ekfrase.explicacao')}</p>
      {carregando ? (
        <p class="dica">{t('nucleo.carregando')}</p>
      ) : !conta && excluida ? (
        <p class="ekf-ok" role="status">
          {t('castelo.conta.excluir.feito', { quando: excluida })}
        </p>
      ) : !conta ? (
        <section class="painel entrar">
          <FormConta t={t} app="ekfrase" idioma={idioma} podeCriar aoEntrar={() => undefined} />
        </section>
      ) : semServidor ? (
        <>
          <p>{t('castelo.conta.ola', { nome: conta.nome })}</p>
          <section class="painel entrar">
            <p>{t('nucleo.midia.sem_servidor')}</p>
            <FormConta t={t} app="ekfrase" idioma={idioma} podeCriar={false} emailInicial={conta.email} aoEntrar={() => undefined} />
          </section>
          <RedeEAparelhos t={t} idioma={idioma} classe="painel conta-secao" />
        </>
      ) : (
        <>
          <p>{t('castelo.conta.ola', { nome: conta.nome })}</p>
          <ConfirmarEmail t={t} app="ekfrase" idioma={idioma} conta={conta} classe="painel conta-secao" />
          <Personagem t={t} />
          <Inventario t={t} />
          <Apps t={t} escolas={conta.organizacoes.map((o) => o.nome)} />
          {/* o kit de recuperação, o cofre trancado (se estiver) e "Seus aparelhos" (X2) */}
          <ChavesDaConta t={t} idioma={idioma} classe="painel conta-secao" />
          <RedeEAparelhos t={t} classe="painel conta-secao" {...exemploDaRede()} />
          <PluginsDaConta t={t} classe="painel conta-secao" />
          <ExcluirConta t={t} aoExcluir={setExcluida} />
        </>
      )}
    </main>
  );
}
