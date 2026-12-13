/*
 * 011 Barbearia Studio — dados da prévia
 * ------------------------------------------------------------------
 * TUDO AQUI É EXEMPLO. Quando o Gui passar os valores reais, troque
 * só este arquivo: serviços, preços, durações, horários e planos.
 *
 * - preco: número em reais (sem "R$").
 * - aPartirDe: true mostra "a partir de" antes do preço.
 * - duracao: minutos que o serviço ocupa na agenda.
 * - horarios: [abre, fecha] por dia da semana (0 = domingo). null = fechado.
 */
window.DATA_011 = {
  negocio: {
    nome: "011 Barbearia Studio",
    barbeiro: "Gui",
    bairro: "Nova Petrópolis – SBC",
    endereco: "Av. Wallace Simonsen, 2106",
    instagram: "https://www.instagram.com/011barbearia_studio/",
    instagramUser: "@011barbearia_studio",
    mapsUrl:
      "https://www.google.com/maps/search/?api=1&query=Av.%20Wallace%20Simonsen%2C%202106%2C%20S%C3%A3o%20Bernardo%20do%20Campo%20-%20SP",
  },

  // Logins de demonstração. ATENÇÃO: num site estático qualquer pessoa pode ler
  // este arquivo, então isto NÃO protege nada. No site final o login vai para um servidor.
  acessos: [
    { email: "cliente@email.com", senha: "cliente123", perfil: "cliente", nome: "Cliente" },
    { email: "guilherme@email.com", senha: "ADM123", perfil: "admin", nome: "Gui" },
  ],

  agenda: {
    diasAntecedencia: 15, // dá para marcar de hoje até daqui a 15 dias (ex.: dia 13 → até dia 28)
    intervalo: 30, // minutos entre um horário e outro
    horarios: {
      0: null, // domingo
      1: null, // segunda
      2: ["09:00", "20:00"],
      3: ["09:00", "20:00"],
      4: ["09:00", "20:00"],
      5: ["09:00", "20:00"],
      6: ["08:00", "18:00"], // sábado
    },
    textoHorarios: [
      ["Ter a sex", "9h–20h"],
      ["Sáb", "8h–18h"],
      ["Dom e seg", "fechado"],
    ],
    // Ocupações de exemplo (só pra agenda parecer real). 0 = agenda vazia.
    ocupacaoExemplo: 0.2,
  },

  pagamento: {
    sinal: 20, // valor do sinal via Pix
    parcelasCartao: 2, // até 2x sem juros
  },

  categorias: [
    { id: "cabelo", nome: "Cabelo", descricao: "Corte na tesoura e máquina, sempre com lavagem e finalização." },
    { id: "barba", nome: "Barba", descricao: "Toalha quente, navalha e produtos próprios para barba." },
    { id: "combos", nome: "Completo", descricao: "Corte e barba juntos, com valor especial." },
  ],

  servicos: [
    { id: "corte", categoria: "cabelo", nome: "Corte", descricao: "Degradê, social ou na tesoura. Lavagem e finalização inclusas.", duracao: 45, preco: 55, maisPedido: true, icone: "tesoura" },
    { id: "corte-infantil", categoria: "cabelo", nome: "Corte infantil", descricao: "Até 12 anos, com paciência e capricho.", duracao: 40, preco: 45, icone: "tesoura" },
    { id: "pezinho", categoria: "cabelo", nome: "Pezinho", descricao: "Acabamento entre um corte e outro.", duracao: 15, preco: 25, icone: "tesoura" },
    { id: "sobrancelha", categoria: "cabelo", nome: "Sobrancelha", descricao: "Design limpo na navalha.", duracao: 10, preco: 20, icone: "navalha" },
    { id: "barba", categoria: "barba", nome: "Barba", descricao: "Modelagem completa com toalha quente e hidratação.", duracao: 30, preco: 45, icone: "navalha" },
    { id: "barba-express", categoria: "barba", nome: "Barba express", descricao: "Alinhamento rápido do contorno.", duracao: 20, preco: 35, icone: "navalha" },
    { id: "corte-barba", categoria: "combos", nome: "Corte + barba", descricao: "O combo completo — R$ 10 mais barato que separado.", duracao: 75, preco: 90, maisPedido: true, icone: "coroa" },
    { id: "corte-barba-sobrancelha", categoria: "combos", nome: "Corte + barba + sobrancelha", descricao: "Saída completa, da cabeça à barba.", duracao: 85, preco: 105, icone: "coroa" },
  ],

  // Quando a pessoa escolhe os serviços separados, sugerimos o combo.
  combos: [
    { id: "corte-barba-sobrancelha", inclui: ["corte", "barba", "sobrancelha"] },
    { id: "corte-barba", inclui: ["corte", "barba"] },
  ],

  // Os 8 cards do resumo na home. "servico" aponta para um serviço;
  // "grupo" junta vários e mostra o menor preço e a menor duração.
  home: [
    { servico: "corte" },
    { servico: "barba" },
    { servico: "corte-barba", destaque: true },
    { servico: "sobrancelha" },
    { servico: "pezinho" },
  ],

  // Clube 011 — sugestão de planos da Ribeiro & Bernardini.
  planos: [
    { nome: "Corte ilimitado", preco: 149, selo: "Mais escolhido", itens: ["Cortes ilimitados no mês", "Agendamento prioritário", "10% off nos demais serviços"] },
    { nome: "Corte + barba ilimitados", preco: 229, selo: "Completo", destaque: true, itens: ["Corte e barba ilimitados", "Agendamento prioritário", "Sobrancelha inclusa"] },
  ],
};
