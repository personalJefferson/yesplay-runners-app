export const metadata = {
  title: "Privacidade — YesPlay Runners",
  description: "Como o app YesPlay Runners usa os dados dos alunos, incluindo a sincronização com o Strava.",
};

export default function PrivacidadePage() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "32px 20px 64px", lineHeight: 1.6 }}>
      <h1>Privacidade — YesPlay Runners</h1>
      <p>
        O app YesPlay Runners é da assessoria de corrida YesPlay Runners, do treinador
        Jefferson, e serve para os alunos dele acompanharem treinos, feedback, evolução,
        ranking e mensalidade.
      </p>
      <h2>O que o app guarda</h2>
      <ul>
        <li>Cadastro do aluno: nome, e-mail, telefone e, se ele preencher, data de nascimento.</li>
        <li>Ficha de saúde preenchida pelo aluno ou pelo treinador (lesões, condições de saúde, peso, altura).</li>
        <li>Treinos planejados, feedback do aluno (esforço, dor, comentário) e provas alvo.</li>
        <li>Mensagens entre aluno e treinador dentro do app e registro de mensalidade.</li>
      </ul>
      <h2>Sincronização com o Strava</h2>
      <p>
        Se o aluno tocar em <strong>Conectar Strava</strong> e autorizar no Strava, o app lê
        apenas o <strong>resumo</strong> das atividades de corrida dele — data e hora, distância,
        tempo, pace médio e frequência cardíaca média — para marcar o treino do dia como feito
        e mostrar a evolução. O app <strong>não</strong> guarda mapa nem trajeto, não publica nada
        no Strava e não usa dado do Strava em inteligência artificial.
      </p>
      <p>
        Quem vê esse resumo é o próprio aluno e o treinador dele, para acompanhar o treino.
        Nenhum outro aluno vê a atividade de outro; o ranking mostra só a quantidade de treinos
        feitos. As chaves de acesso ao Strava ficam só no servidor do app, nunca no celular.
      </p>
      <p>
        O aluno pode desconectar quando quiser no botão <strong>Desconectar Strava</strong> dentro
        do app, ou revogando o acesso nas configurações do Strava. Ao desconectar, o app apaga as
        chaves de acesso e para de importar; os treinos já registrados continuam no histórico dele.
      </p>
      <h2>Quem vê os dados</h2>
      <p>
        Cada aluno vê só os próprios dados. O treinador vê os dados dos alunos dele para montar
        treinos e acompanhar a evolução. Acesso de professor visitante, quando o treinador convida,
        é somente visualização com alunos fictícios de demonstração, sem nenhum dado real.
      </p>
      <h2>Apagar os dados</h2>
      <p>
        Para corrigir ou apagar seus dados, o aluno fala com o treinador Jefferson pelos canais da
        assessoria (WhatsApp ou mensagens dentro do app). Ao excluir um aluno, o cadastro, treinos,
        feedback, mensagens e a conexão com o Strava são apagados.
      </p>
    </main>
  );
}
