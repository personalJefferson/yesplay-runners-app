export const metadata = {
  title: "Privacidade — YesPlay Runners",
  description:
    "Como o app YesPlay Runners usa os dados dos alunos, incluindo a sincronização com o Strava, com o Garmin Connect e com o Polar e a integração com Amazfit/Zepp em preparação.",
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
      <h2>Sincronização com o Garmin Connect</h2>
      <p>
        A integração com o Garmin Connect funciona nos dois sentidos, sempre com o
        consentimento do aluno: o treino feito entra no app e, se o aluno autorizar também
        a permissão de treinos, os treinos planejados da planilha vão para o calendário do
        Garmin Connect dele, para sincronizar com o relógio.
      </p>
      <p>
        Ela só funciona com o consentimento do aluno, que toca em{" "}
        <strong>Conectar Garmin</strong> e autorizará o acesso na tela do Garmin Connect. A partir
        dessa autorização, o app recebe apenas as atividades novas de corrida — o{" "}
        <strong>resumo</strong> de cada treino: data e hora, distância, tempo, pace médio,
        frequência cardíaca média e parciais por quilômetro — para casar com o treino planejado do
        dia, marcar como feito e mostrar a evolução. O app <strong>não</strong> guarda mapa nem
        trajeto e não usa dado do Garmin em inteligência artificial nem repassa a terceiros.
      </p>
      <p>
        Na exportação, quando o aluno toca em <strong>Enviar treinos para o Garmin</strong>, o
        app manda para a conta Garmin dele só os treinos planejados publicados (nome, data,
        blocos, distância ou tempo de cada passo e pace alvo da zona dele). Reenviar atualiza
        o mesmo treino sem duplicar, e treino que sai da planilha é removido do Garmin na
        próxima sincronização. Nenhum dado de saúde ou da ficha do aluno vai nessa exportação.
      </p>
      <p>
        Quem vê esse resumo é o próprio aluno e o treinador dele, para acompanhar o treino.
        Nenhum outro aluno vê a atividade de outro; o ranking mostra só a quantidade de treinos
        feitos. As chaves de acesso ao Garmin ficam só no servidor do app, nunca no celular.
      </p>
      <p>
        O aluno pode desconectar quando quiser no botão <strong>Desconectar Garmin</strong> dentro do app, ou revogando o acesso nas
        configurações do Garmin Connect. Ao desconectar, o app remove do Garmin os treinos
        futuros já enviados, apaga as chaves de acesso e os resumos vindos do Garmin, e para
        de receber atividades novas.
      </p>
      <h2>Sincronização com o Polar</h2>
      <p>
        Se o aluno tocar em <strong>Conectar Polar</strong> e autorizar na tela do Polar
        (conta Polar Flow), o app lê apenas o <strong>resumo</strong> das corridas novas dele —
        data e hora, distância, tempo, pace médio, frequência cardíaca média e parciais por
        quilômetro quando disponíveis — para casar com o treino planejado do dia, marcar como
        feito e mostrar a evolução. Corrida fora da planilha (prova ou extra) fica registrada
        como avulsa, fora do ranking, e o aluno pode completar esforço e dor nela.
      </p>
      <p>
        O app <strong>não</strong> guarda mapa nem trajeto, não publica nada no Polar, não usa
        dado do Polar em inteligência artificial nem repassa a terceiros. A planilha de treinos
        <strong> não</strong> é enviada para o relógio Polar, porque a API pública do Polar é
        somente de leitura e não permite esse envio.
      </p>
      <p>
        Quem vê esse resumo é o próprio aluno e o treinador dele, para acompanhar o treino.
        Nenhum outro aluno vê a atividade de outro; o ranking mostra só a quantidade de treinos
        feitos. As chaves de acesso ao Polar ficam só no servidor do app, nunca no celular.
      </p>
      <p>
        O aluno pode desconectar quando quiser no botão <strong>Desconectar Polar</strong> dentro
        do app, ou revogando o acesso na conta Polar dele. Ao desconectar, o app apaga as chaves
        de acesso e os resumos vindos do Polar, e para de importar; os treinos já registrados
        continuam no histórico dele.
      </p>
      <h2>Integração com Amazfit/Zepp (em preparação)</h2>
      <p>
        A integração com a conta Zepp dos relógios Amazfit está <strong>em preparação</strong> e
        ainda <strong>não está ativa</strong>: hoje o app não recebe nenhum dado da Zepp e nenhum
        aluno conecta a conta Zepp pelo app. Esta seção descreve como ela vai funcionar se for
        aprovada e ativada.
      </p>
      <p>
        Quando ativa, ela funcionará nos dois sentidos, sempre com o consentimento do aluno na
        tela de autorização da Zepp: o app receberá apenas o <strong>resumo</strong> das corridas
        novas — data e hora, distância, tempo, pace médio, frequência cardíaca média e parciais
        por quilômetro quando disponíveis — para casar com o treino planejado do dia e marcar
        como feito; e, se o aluno autorizar, enviará os treinos planejados publicados (nome,
        data, blocos, distância ou tempo de cada passo e pace alvo da zona dele) para o
        calendário de treinamento da conta Zepp dele, para sincronizar com o relógio Amazfit.
      </p>
      <p>
        O app <strong>não</strong> guardará mapa nem trajeto, não usará dado da Zepp em
        inteligência artificial, publicidade ou análise de terceiros, e não venderá nem
        repassará dado da Zepp a terceiros. Quem verá o resumo é o próprio aluno e o treinador
        dele. As chaves de acesso ficarão só no servidor do app, nunca no celular. O aluno
        poderá desconectar quando quiser no app ou revogando o acesso na conta Zepp; ao
        desconectar, o app apagará as chaves de acesso e os resumos vindos da Zepp e removerá
        os treinos futuros já enviados, quando a plataforma permitir.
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
        feedback, mensagens e as conexões com o Strava, com o Garmin Connect, com o Polar e, quando ativa,
        com a Zepp são apagados.
      </p>
    </main>
  );
}
