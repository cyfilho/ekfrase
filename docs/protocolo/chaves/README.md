<!-- SPDX-License-Identifier: MPL-2.0 -->
# O aviso de chave nova (as chaves do lacre da Ekfrase)

Os apps de computador da Ekfrase (o Writer no computador, o Writer OS e o Gravador) só instalam o que vem com o **lacre**:
uma assinatura [minisign](https://jedisct1.github.io/minisign/) feita com uma chave em que o aparelho confia
(`docs/ATUALIZACOES.md` §3). Esta parte diz **como um aparelho passa a confiar numa chave nova sem ser reinstalado**: a
chave antiga assina um pequeno **aviso de chave nova**, e o aparelho que confia na antiga confere o aviso e passa a
confiar também na nova (e deixa de confiar nas que o aviso aposenta). Os avisos formam uma **cadeia**: cada um é
assinado por uma chave em que o aparelho já confiava quando o recebeu.

Implementações de referência: `packages/atualizacoes/src/aviso.ts` (TypeScript: o Writer no computador, o Gravador e
a parte do Writer OS que baixa) e `sistema/writer-os/imagem/raiz/usr/lib/ekfrase/ekfrase-chaves.sh` (bash, `jq` e o
`minisign` do Debian: o serviço root do Writer OS, que confere tudo de novo antes de gravar). Os casos de conformidade
estão em [`casos.json`](casos.json); as duas implementações passam por todos (`tests/chaves.test.ts`; a de bash só
onde houver `bash`, `jq` e `minisign`, como no CI do público). Quem assina o quê e o que fazer se uma chave vazar: §8
(o roteiro completo, com os comandos, é interno da equipe: `docs/ATUALIZACOES.md` §7).

## 1. As chaves e os papéis

Uma chave é uma chave pública minisign (Ed25519): o **id** (16 dígitos hexadecimais maiúsculos, como o minisign
mostra) e a **chave** (a linha em base64 do arquivo `.pub`: 56 caracteres, que decodificam em 42 bytes: `Ed`, os 8 bytes
do id, do byte mais baixo para o mais alto, e os 32 da chave). Cada chave tem um ou dois **papéis**:

| Papel | O que a chave pode assinar |
|---|---|
| `lancamentos` | o que os apps instalam ou conferem: a imagem do Writer OS, os instaladores, os manifestos `.atualizacao.json` e o manifesto do site |
| `avisos` | só os avisos de chave nova |

## 2. A confiança (o estado de um aparelho)

```json
{ "n": 0, "ultimo": null, "chaves": [ { "id": "2B28FD813F9BFCDC", "chave": "RWTc…", "papeis": ["lancamentos", "avisos"] } ] }
```

- `n`: o número do último aviso aplicado (0 = nenhum);
- `ultimo`: o SHA-256 (hexadecimal minúsculo) dos bytes exatos do último aviso aplicado, ou `null` quando `n` é 0;
- `chaves`: de 1 a 16 chaves, sem id repetido; os papéis de cada uma, sem repetir, na ordem `lancamentos`, `avisos`.

A **gênese** é a confiança de onde toda cadeia parte: a da Ekfrase é a chave `2B28FD813F9BFCDC` com os dois papéis
(`packages/atualizacoes/cadeia/genese.json`). Ela nunca muda; o que muda são os avisos que vêm depois dela.

## 3. O aviso

Um arquivo `ekfrase-chave-NNNN.aviso.json` (o `NNNN` é o `n` com quatro dígitos) e a assinatura dele,
`ekfrase-chave-NNNN.aviso.json.minisig`. O aviso é UTF-8, no máximo 4096 bytes, um único objeto JSON com exatamente
estes campos:

```json
{
  "ekfrase": "aviso-de-chave",
  "v": 1,
  "n": 1,
  "anterior": null,
  "data": "2027-03-01",
  "motivo": "rotina",
  "texto": "A chave de avisos da Ekfrase, guardada no cofre, com senha.",
  "nova": { "id": "0123456789ABCDEF", "chave": "RWQ…", "papeis": ["avisos"] },
  "aposentar": []
}
```

| Campo | Regra |
|---|---|
| `ekfrase` | `"aviso-de-chave"` |
| `v` | `1` (a versão do formato) |
| `n` | inteiro de 1 a 9999 |
| `anterior` | o SHA-256 (64 dígitos hexadecimais minúsculos) dos bytes exatos do aviso `n - 1`, ou `null` no aviso 1 |
| `data` | `AAAA-MM-DD` (só informa: o relógio dos aparelhos não é conferido) |
| `motivo` | `"rotina"` (troca planejada) ou `"vazou"` (a chave aposentada pode estar com outra pessoa) |
| `texto` | texto livre (o porquê, para quem lê o aviso) |
| `nova` | objeto com exatamente `id`, `chave` (56 caracteres de base64, sem `=`) e `papeis` (1 ou 2, sem repetir, cada um `lancamentos` ou `avisos`) |
| `aposentar` | lista (até 8, sem repetir) de ids de chaves em que o aparelho deixa de confiar |

**A assinatura** é a do minisign no formato com pré-hash (`ED`; o `minisign -S` faz assim desde a 0.10), com o
comentário de confiança **`Ekfrase aviso de chave <n>`** (por exemplo, `Ekfrase aviso de chave 1`).

## 4. Aplicar um aviso a uma confiança

Na ordem; o primeiro que falha dá o erro, e a confiança não muda:

1. **`tamanho`**: o aviso ou a assinatura passam de 4096 bytes.
2. **`lacre`**: nenhuma chave da confiança com o papel `avisos` confere a assinatura (qualquer comentário). Uma chave
   só de `lancamentos` nunca assina um aviso; uma chave aposentada não está mais na confiança.
3. **`formato`**: o aviso não é um único objeto JSON com os campos da tabela; o comentário de confiança não é
   `Ekfrase aviso de chave <n>` com o `n` do aviso; ou a `nova.chave` não decodifica em 42 bytes começando por `Ed`
   com o id igual a `nova.id`.
4. **`fora-de-ordem`**: o `n` do aviso não é o `n` da confiança mais 1.
5. **`conflito`**: o `anterior` não é o `ultimo` da confiança (o aviso é de outra cadeia).
6. **`regra`**: a `nova.id` já está na confiança, ou um id de `aposentar` não está.
7. **`sem-chave`**: depois de aposentar e acrescentar, não sobra uma chave com o papel `avisos` e outra (ou a mesma)
   com o papel `lancamentos`.

O resultado: `n` do aviso; `ultimo` = o SHA-256 dos bytes do aviso; `chaves` = as da confiança, na mesma ordem, sem as
aposentadas, e a nova no fim (com os papéis na ordem `lancamentos`, `avisos`).

## 5. A cadeia: de onde vêm os avisos

Um aparelho junta os avisos de várias **pastas** (fontes), em ordem de preferência: os que vêm dentro do app (a cadeia
de fábrica), os que ele guardou, os que acabou de baixar. Uma pasta tem no máximo um aviso de cada número (o nome do
arquivo diz o número); um aviso sem o `.minisig` ao lado não conta.

```
confiança = gênese
repetir:
    próximo = confiança.n + 1
    candidatos = o aviso de número `próximo` de cada pasta que o tem, na ordem das pastas
    se não há candidatos: parar
    se dois candidatos têm bytes diferentes: erro `conflito` (no número `próximo`)
    confiança = aplicar(confiança, o primeiro candidato)   (um erro para tudo, com o número)
```

Tudo ou nada: se a cadeia dá erro, o aparelho fica com a confiança que tinha antes de juntar as pastas novas, e a
atualização que precisava da chave nova é recusada (`lacre`).

## 6. Onde os avisos andam e onde ficam guardados

- **No código:** `packages/atualizacoes/cadeia/` (a gênese e os avisos publicados). O `scripts/aviso-de-chave.ts`
  escreve um aviso novo e, depois de assinado, gera `packages/atualizacoes/src/cadeia.ts` (os avisos de fábrica que vão
  dentro dos apps) e confere a cadeia inteira. Cada versão nova dos apps já nasce com a confiança do fim da cadeia.
- **Nos Releases:** o CI do público põe todos os avisos da pasta em cada Release (`writer-os-v*` e `writer-v*`), ao
  lado dos arquivos. Antes de conferir o manifesto de uma atualização, o app baixa os avisos do Release com número
  maior ou igual ao da confiança dele (o igual, para ver se não é de outra cadeia) e aplica a cadeia.
- **Guardados no aparelho:** o Writer no computador em `<userData>/confianca.json`; o Gravador em
  `<pasta do Gravador>/confianca.json` (`{"avisos":[{"n":1,"texto":"…","minisig":"…"}]}`, só os que passam da cadeia de
  fábrica; conferidos de novo a cada abertura). O Writer OS guarda na partição de boot (`/ekfrase-avisos/`, que o
  usuário `writer` não grava): o serviço root os grava ao aplicar uma atualização, e a casca os lê de lá. A instalação
  no disco os leva junto.

## 7. O que esta versão não faz

- Não confere a `data` (os relógios dos aparelhos erram; o Writer OS já ligou com o relógio do BIOS em outro fuso).
- Não revoga sem chave nova: um aviso sempre acrescenta uma chave (aposentar é opcional).
- O site (`ekfrase.com/conferir`, o `npm run conferir-site`) e o catálogo de plugins (`packages/motor`) não guardam
  confiança: o código deles vem do próprio site a cada visita e confere com a chave que estiver nele.

## 8. Quem assina o quê, e se uma chave vazar

**Hoje** a `2B28FD813F9BFCDC` é a única chave e tem os dois papéis. Ela **não foi trocada**: esta versão só ensina os
apps a ler um aviso, para que a troca, quando vier, chegue sozinha a quem já tem um app com este código.

**A partir da troca** (prevista para 2027), duas chaves:

| Chave | Papel | Assina | Guardada |
|---|---|---|---|
| a de lançamentos | `lancamentos` | os Releases (a imagem do Writer OS, os instaladores, o Gravador), os manifestos das atualizações, o manifesto do site, o catálogo dos plugins | sem senha, no segredo do CI do público (assina sozinho) e no computador de quem publica o site |
| a de avisos | `avisos` | só os avisos de chave nova | com senha, fora de qualquer computador ligado à rede: só no cofre da Ekfrase |

A troca são dois avisos publicados juntos: o 1, assinado pela `2B28FD813F9BFCDC`, anuncia a chave de avisos; o 2,
assinado pela de avisos, anuncia a de lançamentos nova e aposenta a `2B28FD813F9BFCDC`. Um app de antes deste código
não sabe ler o aviso e terá de ser reinstalado; por isso a troca espera alguns meses de versões com ele.

**Se uma chave vazar:**
- **A de lançamentos:** a de avisos anuncia uma nova e aposenta a que vazou. A que vazou não consegue anunciar nada (não
  tem o papel `avisos`); o risco é um lançamento falso até o aviso chegar (e os apps nunca voltam para uma versão menor).
- **A de avisos, ou a `2B28FD813F9BFCDC` antes da troca:** a Ekfrase publica o aviso com a chave nova no mesmo dia, com
  `motivo: "vazou"`. Os apps só buscam avisos nos Releases do repositório público da Ekfrase; um aparelho que veja dois
  avisos diferentes com o mesmo número **para de se atualizar** (`conflito`) em vez de escolher, e volta por uma
  instalação nova. Se a corrida for perdida, a saída é uma versão com uma gênese nova, instalada à mão.
- Um Release que não saiu da Ekfrase é apagado e avisado nas Discussions do repositório público.
