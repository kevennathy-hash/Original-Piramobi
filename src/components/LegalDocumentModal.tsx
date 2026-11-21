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
                  cidades do Maranhão, coletamos apenas os dados necessários ao funcionamento do
                  aplicativo:
                </p>
                <ul className="list-disc list-inside space-y-1 pm-text-muted">
                  <li>
                    <strong className="text-[var(--pm-text)]">Dados de cadastro:</strong> nome
                    completo, endereço de e-mail, número de telefone e perfil escolhido (Passageiro
                    ou Motorista).
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">Dados do veículo (Motoristas):</strong>{' '}
                    marca, modelo, cor, placa e ano para identificação segura no embarque.
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">Localização (GPS):</strong> utilizada
                    durante o uso do app para definir ponto de embarque, calcular trajeto estimado e
                    mostrar a aproximação do motorista durante a corrida.
                  </li>
                  <li>
                    <strong className="text-[var(--pm-text)]">
                      Histórico de corridas e avaliações:
                    </strong>{' '}
                    endereços de origem e destino, valores estimados, forma de pagamento selecionada
                    e notas atribuídas.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">2. Como usamos seus dados</h3>
                <p className="pm-text-muted">
                  Seus dados são utilizados exclusivamente para intermediar solicitações de corrida,
                  exibir a localização do embarque, enviar alertas em tempo real sobre o status da
                  viagem e oferecer suporte aos usuários. Nunca vendemos seus dados pessoais a
                  terceiros.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">3. Compartilhamento durante a corrida</h3>
                <p className="pm-text-muted">
                  Quando uma corrida é aceita, o passageiro visualiza o nome, telefone, avaliação e
                  dados do veículo do motorista; o motorista visualiza o nome do passageiro e os
                  endereços de embarque e destino.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">4. Pagamentos e dados financeiros</h3>
                <p className="pm-text-muted">
                  Na fase atual do PiraMobi, os pagamentos são acertados diretamente entre
                  passageiro e motorista em{' '}
                  <strong className="text-[var(--pm-text)]">Dinheiro ou Pix</strong>. O aplicativo
                  não coleta nem armazena números de cartão de crédito ou senhas bancárias.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">
                  5. Seus direitos (LGPD) e exclusão de conta
                </h3>
                <p className="pm-text-muted">
                  Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você
                  pode solicitar atualização, cópia ou exclusão definitiva da sua conta e dos seus
                  dados a qualquer momento pelo e-mail{' '}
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
                  tecnológica de intermediação de corridas particulares com motoristas locais de
                  Pirapemas - MA para deslocamentos urbanos e intermunicipais no Estado do Maranhão.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">2. Cadastro e veracidade das informações</h3>
                <p className="pm-text-muted">
                  Ao criar uma conta como Passageiro ou Motorista, você declara fornecer informações
                  verdadeiras, atualizadas e manter a confidencialidade do seu acesso. Contas que
                  descumprirem regras de convivência, segurança ou veracidade podem ser suspensas.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">3. Regras para Motoristas (Versão Beta)</h3>
                <p className="pm-text-muted">{BETA_COMPLIANCE_NOTICE}</p>
                <p className="pm-text-muted">
                  O motorista é inteiramente responsável pelas condições de segurança do veículo,
                  pelo cumprimento das leis de trânsito brasileiras e pelo atendimento cordial ao
                  passageiro.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">
                  4. Valores, rotas e pagamento direto
                </h3>
                <p className="pm-text-muted">
                  O valor exibido antes da confirmação é uma estimativa baseada na distância do
                  trajeto. O pagamento da viagem é efetuado diretamente ao motorista em{' '}
                  <strong className="text-[var(--pm-text)]">Pix ou Dinheiro</strong> no encerramento
                  da corrida.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">5. Cancelamentos e conduta</h3>
                <p className="pm-text-muted">
                  Passageiros e motoristas podem cancelar corridas informando o motivo antes do
                  início do trajeto. Cancelamentos abusivos, fraudes ou desrespeito podem resultar
                  no bloqueio da conta.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold">6. Aceite e contato</h3>
                <p className="pm-text-muted">
                  O uso do PiraMobi implica a aceitação integral destes Termos de Uso e da Política
                  de Privacidade. Dúvidas ou solicitações podem ser enviadas para{' '}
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
