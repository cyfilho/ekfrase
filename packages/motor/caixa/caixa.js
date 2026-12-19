// SPDX-License-Identifier: MPL-2.0

/*
 * A CAIXA (ARQUITETURA 8.4; especificação docs/protocolo/motor §7). Roda numa origem vazia (o iframe com
 * sandbox="allow-scripts", sem allow-same-origin) e com a CSP de /motor/ (connect-src 'none'). Só repassa:
 * o anfitrião manda o código do plugin e uma porta (MessageChannel); a caixa põe o código num Worker e liga a
 * porta ao Worker. O plugin nunca toca nesta página (o Worker não tem DOM) e esta página não confere nada:
 * quem confere cada pedido é o anfitrião, pelo Correio. Um plugin por caixa: o segundo "iniciar" é ignorado.
 */
(function () {
  'use strict';

  // O que roda no Worker antes do código do plugin: a API `ekfrase` (pedir e atender), sobre o postMessage.
  function preludio(id) {
    var enviar = self.postMessage.bind(self);
    var ouvir = self.addEventListener.bind(self);
    var n = 0;
    var esperando = new Map();
    var atendente = null;
    ouvir('message', function (e) {
      var m = e.data;
      if (!m || typeof m !== 'object') return;
      if (m.t === 'resposta') {
        var r = esperando.get(m.n);
        if (r) {
          esperando.delete(m.n);
          r(m.resposta);
        }
      } else if (m.t === 'chamar') {
        Promise.resolve()
          .then(function () {
            if (!atendente) throw new Error('sem-atendente');
            return atendente(m.dados);
          })
          .then(
            function (valor) {
              enviar({ t: 'retorno', n: m.n, ok: true, valor: valor === undefined ? null : valor });
            },
            function (erro) {
              enviar({ t: 'retorno', n: m.n, ok: false, erro: String((erro && erro.message) || erro).slice(0, 200) });
            },
          );
      }
    });
    self.ekfrase = Object.freeze({
      id: id,
      /** Pede a um app ou serviço do núcleo (o anfitrião confere a permissão). */
      pedir: function (acao, dados) {
        n += 1;
        var k = n;
        return new Promise(function (resolver) {
          esperando.set(k, resolver);
          enviar({ t: 'pedido', n: k, acao: acao, dados: dados === undefined ? null : dados });
        });
      },
      /** O que o plugin faz quando o app o chama: `atender(async (dados) => resultado)`. */
      atender: function (f) {
        atendente = f;
      },
    });
  }

  var iniciada = false;
  addEventListener('message', function (e) {
    var d = e.data;
    if (iniciada || e.source !== parent || !d || d.ekfrase !== 'caixa-iniciar' || !e.ports[0]) return;
    if (typeof d.id !== 'string' || typeof d.codigo !== 'string') return;
    iniciada = true;
    var porta = e.ports[0];
    var fonte = '(' + preludio.toString() + ')(' + JSON.stringify(d.id) + ');\n' + d.codigo;
    var url = URL.createObjectURL(new Blob([fonte], { type: 'text/javascript' }));
    var trabalhador;
    try {
      trabalhador = new Worker(url);
    } catch (erro) {
      porta.postMessage({ t: 'erro' });
      return;
    }
    URL.revokeObjectURL(url);
    trabalhador.onmessage = function (m) {
      porta.postMessage(m.data);
    };
    trabalhador.onerror = function (ev) {
      ev.preventDefault();
      porta.postMessage({ t: 'erro' });
    };
    porta.onmessage = function (m) {
      trabalhador.postMessage(m.data);
    };
    porta.postMessage({ t: 'pronta' });
  });
  // Semgrep: de propósito, a caixa é um iframe sandbox sem origem (opaca), então o destino só pode ser '*'; o site confere e.source e a mensagem não leva segredo
  // nosemgrep: javascript.browser.security.wildcard-postmessage-configuration.wildcard-postmessage-configuration
  parent.postMessage({ ekfrase: 'caixa-pronta' }, '*');
})();
