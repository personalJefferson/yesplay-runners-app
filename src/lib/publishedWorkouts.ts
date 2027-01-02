import { parseDecimalInput, type Workout } from "./domain";
import { formatDistanceKm, toISODate } from "./races";
import { todayInSaoPaulo } from "./studentWeek";
import { workoutTotalKm } from "./workoutDistance";

/**
 * Treinos já gerados/publicados, para o treinador rever e editar.
 *
 * A edição manual sempre existiu no rascunho, antes de publicar. Depois
 * de publicado, o treinador também precisa conseguir olhar o ciclo do
 * aluno e ajustar um treino (título, data, distância e descrição) sem
 * gerar o ciclo de novo. Editar não apaga feedback, evolução nem ranking:
 * só os campos do treino planejado mudam.
 */

const WEEKDAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const WEEKDAY_ORDER: Record<string, number> = {
  Segunda: 0, Terça: 1, Quarta: 2, Quinta: 3, Sexta: 4, Sábado: 5, Domingo: 6,
};

function parseISODate(iso: string): Date | null {
  const match = String(iso ?? "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  // Rejeita data inexistente (ex.: 2026-02-31 viraria março).
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== Number(match[1]) ||
    date.getUTCMonth() !== Number(match[2]) - 1 ||
    date.getUTCDate() !== Number(match[3])
  ) return null;
  return date;
}

/** "Segunda".."Domingo" a partir de uma data aaaa-mm-dd válida. */
export function weekdayNameForISODate(iso: string): string | null {
  const date = parseISODate(iso);
  return date ? WEEKDAY_NAMES[date.getUTCDay()] : null;
}

/**
 * Cabeçalho do cartão de treino: "Quarta · 24/12" — dia da semana com a
 * data ao lado (pedido de Jefferson em 2026-12-22, foto de Minha semana).
 * O ano só aparece quando a data é de outro ano que o atual em
 * America/Sao_Paulo (semana que cruza a virada do ano, ciclo futuro ou
 * histórico antigo); no ano corrente, dia/mês basta e não polui o cartão.
 * Treino sem data gravada (ciclo antigo) mostra só o dia da semana, sem
 * data inventada. Com data válida, o dia sai da própria data, para o
 * cabeçalho nunca mostrar um dia que não bate com a data ao lado.
 */
export function workoutDayLabel(
  workout: Pick<Workout, "weekday" | "scheduledOn">,
  todayISO: string = todayInSaoPaulo(),
): string {
  const iso = workout.scheduledOn;
  if (!iso || !parseISODate(iso)) return workout.weekday;
  const weekday = weekdayNameForISODate(iso) || workout.weekday;
  const dayMonth = `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const year = iso.slice(0, 4) !== todayISO.slice(0, 4) ? `/${iso.slice(0, 4)}` : "";
  return `${weekday} · ${dayMonth}${year}`;
}

/** "segunda, 14/12/2026" para mostrar a data do treino publicado. */
export function formatWorkoutDate(iso?: string): string {
  if (!iso || !parseISODate(iso)) return "sem data marcada";
  const weekday = weekdayNameForISODate(iso)!.toLowerCase();
  return `${weekday}, ${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function sortWorkouts(list: Workout[]): Workout[] {
  return [...list].sort(
    (a, b) =>
      (a.scheduledOn || "9999-12-31").localeCompare(b.scheduledOn || "9999-12-31") ||
      a.week - b.week ||
      (WEEKDAY_ORDER[a.weekday] ?? 7) - (WEEKDAY_ORDER[b.weekday] ?? 7) ||
      a.title.localeCompare(b.title),
  );
}

/** Todos os treinos publicados do aluno, do mais antigo ao mais novo. */
export function publishedWorkoutsForStudent(workouts: Workout[], studentId: string): Workout[] {
  return sortWorkouts(workouts.filter((workout) => workout.studentId === studentId));
}

/**
 * Filtro da tela Treinos do aluno (professor): olhar só o que o aluno
 * já realizou, sem misturar com os pendentes do mês publicado.
 * "feitos" é só status feito; adaptado e não feito têm filtro próprio.
 */
export type PublishedWorkoutFilter = "todos" | "feitos" | "adaptados" | "nao-feitos" | "strava" | "garmin" | "polar";

export function filterPublishedWorkouts(
  workouts: Workout[],
  filter: PublishedWorkoutFilter,
  // Mantido na assinatura para a tela informar a data de referência.
  _todayISO?: string,
): Workout[] {
  if (filter === "todos") return workouts;
  // Só os sincronizados do Strava (com Dados do Strava + parciais):
  // atalho do treinador no celular para não rolar a planilha inteira
  // atrás do treino que caiu sozinho.
  if (filter === "strava") return workouts.filter((workout) => Boolean(workout.strava));
  if (filter === "garmin") return workouts.filter((workout) => Boolean(workout.garmin));
  if (filter === "polar") return workouts.filter((workout) => Boolean(workout.polar));
  const status = filter === "feitos" ? "feito" : filter === "adaptados" ? "adaptado" : "nao-feito";
  return workouts.filter((workout) => workout.status === status);
}

/** Onde a semana está em relação à semana visível de hoje. */
export type PublishedWeekPeriod = "atual" | "proxima" | "passada" | "sem-data";

export interface PublishedWeekGroup {
  week: number;
  workouts: Workout[];
  period: PublishedWeekPeriod;
  /** Primeira e última data da semana (aaaa-mm-dd), se houver. */
  startsOn?: string;
  endsOn?: string;
}

export interface PublishedCycleGroup {
  /** cycle_id do banco, ou "sem-ciclo" para treino antigo/demonstração. */
  key: string;
  title: string;
  startsOn?: string;
  workouts: Workout[];
  weeks: PublishedWeekGroup[];
}

/**
 * Janela da semana visível (segunda a domingo) a partir de hoje em
 * America/Sao_Paulo, alinhada à tela do aluno: no domingo a semana
 * seguinte já é a visível. A semana que termina no próprio domingo
 * continua tratada como atual na ordenação do treinador (ver
 * weekPeriod), para o treino/prova de hoje não cair recolhido nas
 * semanas passadas justamente no dia dele.
 */
function visibleWeekWindow(todayISO: string): { mondayISO: string; sundayISO: string } {
  const today = parseISODate(todayISO) || parseISODate(todayInSaoPaulo())!;
  const weekday = today.getUTCDay(); // 0 = domingo
  const monday = new Date(today.getTime() + (weekday === 0 ? 1 : -((weekday + 6) % 7)) * 86_400_000);
  const sunday = new Date(monday.getTime() + 6 * 86_400_000);
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return { mondayISO: iso(monday), sundayISO: iso(sunday) };
}

function weekPeriod(
  startsOn: string | undefined,
  endsOn: string | undefined,
  todayISO: string,
  window: { mondayISO: string; sundayISO: string },
): PublishedWeekPeriod {
  if (!startsOn || !endsOn) return "sem-data";
  if (startsOn <= window.sundayISO && endsOn >= window.mondayISO) return "atual";
  // Domingo: a janela já virou para a semana seguinte, mas a semana que
  // termina hoje ainda é a de hoje para o treinador conferir.
  if (endsOn === todayISO && endsOn < window.mondayISO) return "atual";
  return startsOn > window.sundayISO ? "proxima" : "passada";
}

const PERIOD_ORDER: Record<PublishedWeekPeriod, number> = {
  atual: 0,
  proxima: 1,
  "sem-data": 2,
  passada: 3,
};

/**
 * Ordem pedida por Jefferson (2026-12-28): a semana que estamos bem em
 * cima, descendo aparecem as próximas semanas em ordem, e as semanas
 * passadas ficam depois (recolhidas na tela), sem sumir. Dentro da
 * semana, dias de segunda a domingo (sortWorkouts).
 */
function sortWeekGroups(weeks: PublishedWeekGroup[]): PublishedWeekGroup[] {
  return [...weeks].sort((a, b) => {
    const byPeriod = PERIOD_ORDER[a.period] - PERIOD_ORDER[b.period];
    if (byPeriod) return byPeriod;
    if (a.period === "passada") {
      // Passada mais recente primeiro, logo depois das próximas.
      return (b.endsOn || "").localeCompare(a.endsOn || "") || b.week - a.week;
    }
    return (a.startsOn || "9999-12-31").localeCompare(b.startsOn || "9999-12-31") || a.week - b.week;
  });
}

/**
 * Agrupa os treinos publicados por ciclo (e, dentro do ciclo, por
 * semana) para o treinador olhar o mês inteiro de uma vez. A semana
 * atual vem bem em cima, depois as próximas em ordem e as passadas por
 * último; entre ciclos, quem tem a semana atual (ou a próxima mais
 * perto) vem primeiro. Treino sem ciclo conhecido cai num grupo
 * próprio, sem sumir da tela.
 */
export function groupPublishedWorkouts(
  workouts: Workout[],
  studentId: string,
  filter: PublishedWorkoutFilter = "todos",
  todayISO?: string,
): PublishedCycleGroup[] {
  const own = filterPublishedWorkouts(publishedWorkoutsForStudent(workouts, studentId), filter, todayISO);
  const groups = new Map<string, PublishedCycleGroup>();
  for (const workout of own) {
    const key = workout.cycleId || "sem-ciclo";
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        title: workout.cycleTitle || (workout.cycleId ? "Ciclo publicado" : "Treinos publicados"),
        startsOn: workout.cycleStartsOn,
        workouts: [],
        weeks: [],
      };
      groups.set(key, group);
    }
    group.workouts.push(workout);
    if (!group.startsOn && workout.cycleStartsOn) group.startsOn = workout.cycleStartsOn;
  }
  const referenceToday = todayISO && parseISODate(todayISO) ? todayISO.slice(0, 10) : todayInSaoPaulo();
  const window = visibleWeekWindow(referenceToday);
  const list = [...groups.values()];
  for (const group of list) {
    const byWeek = new Map<number, Workout[]>();
    for (const workout of group.workouts) {
      const weekList = byWeek.get(workout.week) || [];
      weekList.push(workout);
      byWeek.set(workout.week, weekList);
    }
    group.weeks = sortWeekGroups(
      [...byWeek.entries()].map(([week, weekWorkouts]) => {
        const sorted = sortWorkouts(weekWorkouts);
        const dates = sorted
          .map((workout) => workout.scheduledOn)
          .filter((iso): iso is string => Boolean(iso && parseISODate(iso)))
          .sort();
        const startsOn = dates[0];
        const endsOn = dates[dates.length - 1];
        return {
          week,
          workouts: sorted,
          period: weekPeriod(startsOn, endsOn, referenceToday, window),
          startsOn,
          endsOn,
        };
      }),
    );
  }
  // Ciclo da semana atual primeiro; depois o da próxima semana mais
  // perto; ciclo só de semanas passadas por último, mais recente antes.
  const groupRank = (group: PublishedCycleGroup) => {
    const best = group.weeks[0];
    return best ? PERIOD_ORDER[best.period] : 4;
  };
  return list.sort((a, b) => {
    const byRank = groupRank(a) - groupRank(b);
    if (byRank) return byRank;
    const aWeek = a.weeks[0];
    const bWeek = b.weeks[0];
    if (aWeek?.period === "passada" && bWeek?.period === "passada") {
      return (bWeek.endsOn || "").localeCompare(aWeek.endsOn || "");
    }
    return (aWeek?.startsOn || "9999-12-31").localeCompare(bWeek?.startsOn || "9999-12-31");
  });
}

export interface PublishedWorkoutEditInput {
  title: string;
  /** aaaa-mm-dd; vazio limpa a data (treino antigo sem data). */
  scheduledOn: string;
  /** km, aceita vírgula decimal. */
  distanceKm: string;
  description: string;
}

export interface PublishedWorkoutEdit {
  title: string;
  scheduledOn?: string;
  weekday: string;
  distanceKm: number;
  description: string;
}

/**
 * Valida a edição de um treino publicado. O dia da semana acompanha a
 * data nova; sem data, mantém o dia que já estava no treino.
 */
export function validatePublishedWorkoutEdit(
  input: PublishedWorkoutEditInput,
  currentWeekday: string,
): { edit: PublishedWorkoutEdit } | { error: string } {
  const title = input.title.trim();
  if (!title) return { error: "O título do treino não pode ficar vazio." };
  const description = input.description.trim();
  if (!description) return { error: "A descrição do treino não pode ficar vazia." };
  const scheduledOn = input.scheduledOn.trim();
  if (scheduledOn && !parseISODate(scheduledOn)) {
    return { error: "Data inválida. Confira o dia, o mês e o ano do treino." };
  }
  const distanceKm = parseDecimalInput(input.distanceKm);
  if (distanceKm === null || Number.isNaN(distanceKm) || distanceKm < 0) {
    return { error: "Distância inválida. Use km com vírgula, ex.: 8,5 (ou 0 para treino sem distância)." };
  }
  return {
    edit: {
      title,
      scheduledOn: scheduledOn || undefined,
      weekday: scheduledOn ? weekdayNameForISODate(scheduledOn)! : currentWeekday,
      // Total soma todos os blocos da descrição editada
      // (aquecimento + alvo + desaquecimento), não só a parte principal.
      distanceKm: workoutTotalKm({ description, distanceKm }),
      description,
    },
  };
}

/**
 * Aplica a edição só nos campos do treino planejado. Status, feedback,
 * distância/pace reais e esforço do aluno continuam como estavam, para
 * evolução e ranking não quebrarem ao editar um treino já registrado.
 */
export function applyPublishedWorkoutEdit(workout: Workout, edit: PublishedWorkoutEdit): Workout {
  return {
    ...workout,
    title: edit.title,
    scheduledOn: edit.scheduledOn,
    weekday: edit.weekday,
    distanceKm: edit.distanceKm,
    description: edit.description,
  };
}

/**
 * Aviso ao aluno quando o treinador edita um treino já publicado.
 *
 * Só treino de hoje em diante (ou sem data marcada) gera mensagem:
 * correção retroativa em treino passado não vira ruído na conversa.
 * Retorna o texto pronto para a tabela `messages`, ou `null` quando
 * não é para avisar. `today` aceita Date (fuso local de quem edita)
 * ou aaaa-mm-dd, para o teste não depender do relógio.
 */
export function publishedWorkoutEditNoticeMessage(
  edit: Pick<PublishedWorkoutEdit, "title" | "scheduledOn" | "distanceKm">,
  today: Date | string = new Date(),
): string | null {
  const scheduledOn = edit.scheduledOn && parseISODate(edit.scheduledOn)
    ? edit.scheduledOn.slice(0, 10)
    : undefined;
  const todayISO = today instanceof Date ? toISODate(today) : String(today).slice(0, 10);
  if (scheduledOn && scheduledOn < todayISO) return null;
  const when = scheduledOn ? ` de ${scheduledOn.slice(8, 10)}/${scheduledOn.slice(5, 7)}` : "";
  const distance = edit.distanceKm > 0 ? ` · ${formatDistanceKm(edit.distanceKm)} km` : "";
  return `Atualizei seu treino${when}: ${edit.title.trim()}${distance}. Confere em Minha semana antes de sair para correr.`;
}
