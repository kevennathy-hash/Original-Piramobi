import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { BETA_COMPLIANCE_NOTICE, BRAND_ASSETS } from '../constants';

export type LegalDocType = 'privacy' | 'terms';

interface LegalDocumentPageProps {
  type: LegalDocType;
  onClose?: () => void;
  onSwitchType?: (next: LegalDocType) => void;
}

export function LegalDocumentPage({
  type,
  onClose,
  onSwitchType,
}: LegalDocumentPageProps) {
  const isPrivacy = type === 'privacy';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isPrivacy ? 'Política de Privacidade' : 'Termos de Uso'}
      className="fixed inset-0 z-50 pm-canvas flex flex-col overflow-hidden"
    >
      {/* Native App Top Header */}
      <header className="shrink-0 bg-[#0F172A] dark:bg-[#0B111C] text-white border-b border-slate-800 safe-pt">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Voltar"
                className="w-9 h-9 rounded-xl bg-white/10 text-white flex items-center justify-center active:scale-95 transition-transform shrink-0 hover:bg-white/15"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <img
              src={BRAND_ASSETS.appIcon}
              alt="PiraMobi"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg object-cover shrink-0 border border-white/15"
            />
            <h1 className="font-display text-base font-bold text-white truncate">
              {isPrivacy ? 'Política de Privacidade' : 'Termos de Uso'}
            </h1>
          </div>

          {onSwitchType && (
            <button
              type="button"
              onClick={() => onSwitchType(isPrivacy ? 'terms' : 'privacy')}
              className="text-xs font-semibold text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              {isPrivacy ? 'Ver Termos' : 'Ver Privacidade'}
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Legal Content */}
      <main className="flex-1 overflow-y-auto px-4 py-5">
        <article className="max-w-2xl mx-auto pm-card border rounded-2xl p-5 sm:p-7 space-y-5 text-sm leading-relaxed">
          <div className="flex items-center gap-3 pb-4 border-b pm-divider">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB]/15 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
              {isPrivacy ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <FileText className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="font-display text-lg font-bold">
                {isPrivacy
                  ? 'Política de Privacidade — PiraMobi'
                  : 'Termos de Uso — PiraMobi'}
              </h2>
              <p className="text-xs pm-text-muted">
                Pirapemas - MA · Última atualização: Novembro de 2026
              </p>
            </div>
          </div>

          {isPrivacy ? (
            <>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold">1. Dados que coletamos</h3>
                <p className="pm-text-muted">
                  Para conectar passageiros e motoristas particulares em Pirapemas - MA e demais
                  cidades do Maranhão com o menor volume possível de informações, coletamos apenas o
                  necessário ao funcionamento do aplicativo:
                </p>
                <ul className="list-disc list-inside space-y-1 pm-text-muted">
                  <li>
                    <strong className="text-[var(--pm-text)]">Dados de cadastro:</strong> nome,
                    endereço de e-mail, número de telefone e perfil escolhido (Passageiro ou
                    Motorista).
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">Dados do veículo (Motoristas):</strong>{' '}
                    marca, modelo, cor, placa e ano para identificação segura no embarque.
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">
                      Localização em primeiro e segundo plano (GPS):
                    </strong>{' '}
                    nos passageiros, a localização é lida apenas quando solicitada na busca ou durante
                    a corrida. Nos motoristas, quando o modo online ou uma corrida está ativo(a) —
                    inclusive em segundo plano no aplicativo Android (Median.co) — o GPS calcula rotas
                    (preferindo vias pavimentadas e recalculando em caso de desvio), estima tempo de
                    chegada e envia avisos de aproximação. Ao ficar offline ou sair da conta, a
                    coleta em segundo plano é imediatamente interrompida.
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">
                      Histórico temporário e chat da corrida:
                    </strong>{' '}
                    endereços de origem e destino, forma de pagamento, avaliações e mensagens do chat
                    interno da viagem.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">2. Minimização de privacidade em cada etapa</h3>
                <ul className="list-disc list-inside space-y-1 pm-text-muted">
                  <li>
                    <strong className="text-[var(--pm-text)]">Antes do aceite:</strong> motoristas
                    visualizam apenas o primeiro nome e a inicial do sobrenome do passageiro, sem
                    exposição de telefone ou e-mail pessoal.
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">Durante a corrida:</strong> o telefone
                    do motorista é exibido de forma mascarada por padrão (com opção de revelar quando
                    necessário) e o chat interno dispensa o compartilhamento de número fora do app.
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">Chave Pix restrita:</strong> a chave
                    Pix do motorista é vinculada à corrida exclusivamente quando o pagamento escolhido
                    for Pix, nunca em viagens em dinheiro.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">
                  3. Retenção de 24h, cache offline e limpeza ao sair
                </h3>
                <p className="pm-text-muted">
                  Registros detalhados de corridas concluídas ou canceladas, mensagens temporárias de
                  chat, rastreamento ao vivo e notificações são{' '}
                  <strong className="text-[var(--pm-text)]">excluídos automaticamente após 24 horas</strong>.
                  O aplicativo armazena em cache local apenas as rotas recentes necessárias para
                  economia de dados e continuidade sem internet, apagando esses dados locais
                  automaticamente ao encerrar a sessão (<strong className="text-[var(--pm-text)]">Sair</strong>).
                  Permanecem guardados apenas os registros financeiros obrigatórios de comissões e
                  eventuais denúncias para auditoria de segurança.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">4. Pagamentos e segurança</h3>
                <p className="pm-text-muted">
                  Os pagamentos das corridas são acertados diretamente entre passageiro e motorista
                  em <strong className="text-[var(--pm-text)]">Dinheiro ou Pix</strong>. O PiraMobi
                  não coleta senhas bancárias nem dados de cartão de crédito, e nunca vende dados a
                  terceiros. As comunicações utilizam conexão criptografada (HTTPS/TLS), controle de
                  acesso autenticado por função e isolamento rigoroso por participante da corrida.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">
                  5. Seus direitos (LGPD) e contato
                </h3>
                <p className="pm-text-muted">
                  Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você
                  pode solicitar atualização, cópia, revogação de consentimento ou exclusão
                  definitiva da sua conta pelo e-mail{' '}
                  <span className="font-semibold text-[var(--pm-text)]">suporte@piramobi.app</span>.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold">1. Objeto do aplicativo</h3>
                <p className="pm-text-muted">
                  O <strong className="text-[var(--pm-text)]">PiraMobi</strong> é uma plataforma
                  tecnológica de intermediação de corridas particulares (Carro e Mototáxi) com
                  motoristas locais em Pirapemas - MA e deslocamentos intermunicipais no Estado do
                  Maranhão.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">2. Cadastro, aprovação e segurança</h3>
                <p className="pm-text-muted">
                  Ao criar uma conta como Passageiro ou Motorista, você declara fornecer informações
                  verdadeiras e manter seu acesso protegido. Motoristas passam por análise cadastral
                  antes de receber solicitações. O uso indevido de dados de participantes ou
                  tentativas de fraude resultam em suspensão ou banimento após auditoria.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">3. Regras para Motoristas (Versão Beta)</h3>
                <p className="pm-text-muted">{BETA_COMPLIANCE_NOTICE}</p>
                <p className="pm-text-muted">
                  O motorista é responsável pelas condições de segurança do veículo, cumprimento das
                  leis de trânsito e ativação legítima do GPS apenas durante o turno de atendimento.
                  No app Android (Median.co), a localização em segundo plano permanece ativa somente
                  enquanto o motorista estiver online ou em corrida.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">
                  4. Rotas, vias pavimentadas e recálculo automático
                </h3>
                <p className="pm-text-muted">
                  Ao aceitar uma corrida, a navegação prioriza como 1ª parada o endereço de embarque
                  do passageiro e, em seguida, o destino final. O sistema busca evitar estradas de
                  terra sempre que houver alternativa pavimentada viável, mantendo a continuidade da
                  rota quando o veículo já estiver em via não pavimentada, além de recalcular o
                  trajeto automaticamente em caso de desvio ou entrada errada e preservar a rota em
                  cache local diante de queda de sinal.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">
                  5. Valores, pagamento direto e cancelamentos
                </h3>
                <p className="pm-text-muted">
                  O valor exibido antes da confirmação é estimado com base na distância e duração
                  prevista. O pagamento da viagem é feito diretamente ao motorista em{' '}
                  <strong className="text-[var(--pm-text)]">Pix ou Dinheiro</strong> no encerramento.
                  Cancelamentos devem ser feitos antes do início do trajeto informando o motivo.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">6. Aceite e contato</h3>
                <p className="pm-text-muted">
                  O uso do PiraMobi implica a aceitação integral destes Termos de Uso e da Política
                  de Privacidade. Dúvidas, denúncias ou solicitações LGPD podem ser enviadas para{' '}
                  <span className="font-semibold text-[var(--pm-text)]">suporte@piramobi.app</span>.
                </p>
              </section>
            </>
          )}

          {onClose && (
            <div className="pt-2">
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] active:scale-[0.98] transition-all"
              >
                Entendi e voltar
              </button>
            </div>
          )}
        </article>
      </main>
    </div>
  );
}
