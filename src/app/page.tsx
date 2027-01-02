"use client";

import Image from "next/image";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  adherence,
  calculateBmi,
  calculateZonesFromZ5,
  completedInMonth,
  completedWorkoutsLabel,
  formatHealthNumber,
  speedLabelForPace,
  healthSummary,
  parseDecimalInput,
  validateHealthProfile,
  demoAlerts,
  demoStudents,
  formatPace,
  generateCycle,
  MONTHLY_FEE,
  formatBRL,
  studentFee,
  rankStudents,
  type CoachAlert,
  type CycleDraft,
  type Frequency,
  type PaymentStatus,
  type Student,
  type Workout,
  type WorkoutStatus,
} from "@/lib/domain";
import qrcode from "qrcode-generator";
import { parseStudentsCsv, type CsvImportResult } from "@/lib/csv";
import {
  buildStudentMonthlyPix,
  COACH_PIX_CITY,
  COACH_PIX_KEY_DISPLAY,
  COACH_PIX_RECEIVER_NAME,
} from "@/lib/pix";
import { formatDuration, formatWatchPace, parsePaceToSeconds, parseWatchFile } from "@/lib/watchImport";
import { buildInviteWhatsAppMessage } from "@/lib/inviteMessage";
import {
  countUnread,
  formatMessageTime,
  isMessagesTableMissing,
  messagePreview,
  messagesForStudent,
  summarizeConversations,
  type ChatMessage,
} from "@/lib/messages";
import {
  activePlanDeletionConfirmation,
  activePlanSummary,
  alertDeletionTarget,
  deletePasswordMatches,
  isDeleteStudentFunctionMissing,
  isDeleteActivePlanFunctionMissing,
  isDeleteStudentWorkoutsFunctionMissing,
  isDeleteSingleWorkoutFunctionMissing,
  singleWorkoutDeletionConfirmation,
  withoutWorkout,
  workoutDeletionNoticeMessage,
  withoutStudent,
  withoutStudentAlerts,
  withoutActivePlan,
  withoutStudentWorkoutAlerts,
} from "@/lib/deletion";
import { cyclePublishFailureMessage, cycleWeeksForDatabase, isCycleWeeksConstraintError, legacyCycleWeeks } from "@/lib/cyclePublish";
import { fetchAllPages } from "@/lib/pagedQuery";
import { billingNoticeLabel, type BillingNoticeChannel, type BillingNoticeKind } from "@/lib/billingNotices";
import { getSupabaseBrowserClient, isSupabaseConfigured, loadRuntimeConfig } from "@/lib/supabase";
import { aggregateEvolution, chartPoints, formatKm, summarizeEvolution, type EvolutionPeriod, type EvolutionRecord } from "@/lib/evolution";
import { importWorkoutsPdf, type PdfImportResult } from "@/lib/pdfImport";
import { feedbackStudentWorkouts, studentWeekLabel, studentWeekWindow, todayInSaoPaulo, visibleStudentWorkouts } from "@/lib/studentWeek";
import { feedbackFormFromWorkout, feedbackSuccessMessage, hasPostedFeedback, preservedFeedbackNumbers } from "@/lib/feedbackNotice";
import { manualLinkCandidateIds, parseStoredStravaSplits, stravaDataLines, stravaMatchLabel, stravaSplitRows } from "@/lib/strava";
import { garminDataLines, garminMatchLabel } from "@/lib/garmin";
import { polarDataLines, polarMatchLabel } from "@/lib/polar";
import { garminExportResultLabel, type GarminExportResultLine } from "@/lib/garminExport";
import { formatWorkoutKmBR, workoutTotalKm } from "@/lib/workoutDistance";
import { avulsaFeedbackLabel, raceOnActivityDate } from "@/lib/avulsaFeedback";
import { isMismatchedLink, unlinkConfirmationText } from "@/lib/unlinkActivity";
import { CORRECTABLE_STATUSES, statusCorrectionConfirmation, statusCorrectionLabel, type CorrectableStatus } from "@/lib/workoutStatus";
import {
  COACH_COMMENT_SETUP_MESSAGE,
  canCoachCommentOnWorkout,
  coachCommentKey,
  commentForTarget,
  formatCoachCommentWhen,
  isCoachCommentsTableMissing,
  type CoachCommentTarget,
  type CoachWorkoutComment,
} from "@/lib/coachComment";
import {
  billingCycleState,
  billingReferenceLabel,
  billingScheduleDates,
  billingStartLabel,
  DEFAULT_BILLING_SETTINGS,
  formatBillingDate,
  formatBillingDayMonth,
  isBillingActive,
  isStudentDueDaySetupMissing,
  loadBillingSettings,
  normalizeStudentDueDay,
  studentBillingCycleState,
  studentBillingSettings,
  STUDENT_DUE_DAY_SETUP_MESSAGE,
  validateBillingSettings,
  validateStudentDueDay,
  type BillingSettings,
} from "@/lib/billing";
import {
  applyPublishedWorkoutEdit,
  filterPublishedWorkouts,
  formatWorkoutDate,
  groupPublishedWorkouts,
  publishedWorkoutEditNoticeMessage,
  validatePublishedWorkoutEdit,
  workoutDayLabel,
  type PublishedWorkoutEditInput,
  type PublishedWorkoutFilter,
} from "@/lib/publishedWorkouts";
import {
  formatDistanceKm,
  formatRaceDate,
  goalPaceLabel,
  isRacesTableMissing,
  nextTargetRace,
  raceCountdownLabel,
  racePriorityLabel,
  raceTargetLabel,
  racesForStudent,
  toISODate,
  validateRaceInput,
  type RaceFormInput,
  type StudentRace,
} from "@/lib/races";
import {
  adjustZonesFromMonth,
  analyzeLastMonth,
  copyPlanToStudent,
  formatGoalDateLabel,
  formatKmBR,
  generateGoalPlan,
  GOAL_FOCUS_LABEL,
  GOAL_SHORTCUTS_KM,
  lastPlanStats,
  monthsUntilRace,
  parseCreationRequest,
  planEndFromDuration,
  progressionFromEvolution,
  studentPlanOptions,
  validateGoalInput,
  validatePlanPeriod,
  zonesToSaveOnPublish,
  type GoalFocus,
} from "@/lib/trainingPlan";
import {
  EXISTING_ACCOUNT_NOTICE,
  PENDING_INVITE_STORAGE_KEY,
  RETURNING_STUDENT_NOT_ACTIVATED,
  UNLINKED_LOGIN_MESSAGE,
  isAlreadyRegisteredError,
  isNoReturningInviteError,
  isReturningStudentFunctionMissing,
  isReturningStudentV2Missing,
  resolvePendingInviteCode,
  returningLinkAttempt,
  translateAuthError,
} from "@/lib/authFlow";
import { mustChangePassword, suggestProvisionalPassword, validateProvisionalPassword } from "@/lib/studentAccount";
import {
  isVisitorAccessMissing,
  validateVisitorInviteForm,
  visitorDemoData,
  visitorInviteLink,
  visitorInviteStatus,
  visitorInviteStatusLabel,
  visitorLoginDecision,
  type VisitorInvite,
} from "@/lib/visitor";
import {
  isIOSDevice,
  pushButtonState,
  pushViewFromUrl,
  vapidPublicKeyToBytes,
  type PushButtonState,
} from "@/lib/push";
import {
  billingResumeMonthAfter,
  creationEligibleStudents,
  isBillingExemptForMonth,
  isPauseSetupMissing,
  isStudentPaused,
  PAUSED_STUDENT_NOTICE,
  PAUSE_SETUP_MESSAGE,
} from "@/lib/pause";
import {
  demoPartners,
  emptyPartnerForm,
  isPartnerSaveNoRows,
  isPartnersTableMissing,
  mergeSavedPartner,
  normalizeWhatsapp,
  partnerDiscountLabel,
  partnerWhatsappLink,
  validatePartnerForm,
  type Partner,
  type PartnerForm,
} from "@/lib/partners";
import {
  BIRTHDAY_SETUP_MESSAGE,
  birthdayLabel,
  isBirthdayOn,
  isBirthdaySetupMissing,
  validateBirthDate,
} from "@/lib/birthday";

type Role = "coach" | "student" | "blocked" | "paused" | "visitor" | null;
type View = "painel" | "alunos" | "gerador" | "treinos" | "pagamentos" | "alertas" | "mensagens" | "semana" | "evolucao" | "ficha" | "provas" | "ranking" | "pagamento" | "consultas";

function paymentPillLabel(student: Student, billing: BillingSettings, active: boolean): string {
  if (student.manualBlock) return paymentLabel.bloqueado;
  if (isStudentPaused(student)) return paymentLabel.pausado;
  if (!active) return `Começa em ${billingStartLabel(billing)}`;
  const referenceMonth = studentBillingCycleState(billing, student.billingDueDay, todayInSaoPaulo(), false).referenceMonth;
  if (isBillingExemptForMonth(student, referenceMonth) && student.billingResumeMonth) {
    return `Mensalidade volta em ${billingReferenceLabel(student.billingResumeMonth)}`;
  }
  return paymentLabel[student.paymentStatus];
}

const paymentLabel: Record<PaymentStatus, string> = {
  pago: "Pago",
  pendente: "Pendente",
  atrasado: "Atrasado",
  bloqueado: "Bloqueado",
  pausado: "Pausado",
};

const statusLabel: Record<WorkoutStatus, string> = {
  pendente: "Pendente",
  feito: "Feito",
  adaptado: "Adaptado",
  "nao-feito": "Não feito",
};

/**
 * Descrição do treino linha a linha: treino forte vem em blocos
 * ("Bloco 1 · Educativos: ...") e cada bloco aparece separado, com o
 * nome em destaque. Descrição antiga em texto corrido continua igual.
 */
function WorkoutDescription({ description }: { description: string }) {
  const lines = String(description ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  return (
    <>
      {lines.map((line, index) => {
        const block = line.match(/^(Bloco \d+ · [^:]+):\s*(.*)$/);
        return block ? (
          <p className="muted" key={index} style={{ margin: "4px 0" }}>
            <strong>{block[1]}:</strong> {block[2]}
          </p>
        ) : (
          <p className="muted" key={index} style={{ margin: "4px 0" }}>{line}</p>
        );
      })}
    </>
  );
}


/**
 * Bloco "Dados do Strava" no treino sincronizado: o que foi feito lá
 * (distância, tempo, pace médio, FC média, data/hora) ao lado do
 * planejado, para Jefferson verificar planejado × feito num olhar.
 * Só resumo, sem mapa; visitante demo nunca tem esse dado.
 */
function StravaDataBlock({ workout }: { workout: Workout }) {
  if (!workout.strava) return null;
  const splitRows = stravaSplitRows(workout.strava.splits);
  return (
    <div className="strava-data">
      <p style={{ margin: "2px 0" }}><strong>🏃 Dados do Strava</strong></p>
      {stravaDataLines(workoutTotalKm(workout), workout.strava).map((line) => (
        <p className="muted" key={line} style={{ margin: "2px 0" }}>{line}</p>
      ))}
      {!!splitRows.length && (
        <div className="strava-splits">
          <p style={{ margin: "2px 0 6px" }}><strong>Parciais por km</strong></p>
          {splitRows.map((row, index) => (
            <div key={index} className="strava-split">
              <span className="muted strava-split-label">{row.label}</span>
              <span className="strava-split-bar">
                <span style={{ width: `${row.widthPercent}%` }} />
              </span>
              <span className="strava-split-pace">
                {row.paceLabel}
                {row.avgHeartRate ? <span className="muted"> · {row.avgHeartRate} bpm</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Bloco "Dados do Garmin" no treino sincronizado: feito × planejado,
 * tempo, pace, FC e parciais por km, para Jefferson verificar no
 * celular. Só resumo, sem mapa; visitante demo nunca tem esse dado.
 */
function GarminDataBlock({ workout }: { workout: Workout }) {
  if (!workout.garmin) return null;
  const splitRows = stravaSplitRows(workout.garmin.splits);
  return (
    <div className="strava-data">
      <p style={{ margin: "2px 0" }}><strong>⌚ Dados do Garmin</strong></p>
      {garminDataLines(workoutTotalKm(workout), workout.garmin).map((line) => (
        <p className="muted" key={line} style={{ margin: "2px 0" }}>{line}</p>
      ))}
      {!!splitRows.length && (
        <div className="strava-splits">
          <p style={{ margin: "2px 0 6px" }}><strong>Parciais por km</strong></p>
          {splitRows.map((row, index) => (
            <div key={index} className="strava-split">
              <span className="muted strava-split-label">{row.label}</span>
              <span className="strava-split-bar">
                <span style={{ width: `${row.widthPercent}%` }} />
              </span>
              <span className="strava-split-pace">
                {row.paceLabel}
                {row.avgHeartRate ? <span className="muted"> · {row.avgHeartRate} bpm</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Bloco "Dados do Polar" no treino sincronizado: feito × planejado,
 * tempo, pace, FC e parciais por km. Só resumo, sem mapa/trajeto;
 * visitante demo nunca tem esse dado.
 */
function PolarDataBlock({ workout }: { workout: Workout }) {
  if (!workout.polar) return null;
  const splitRows = stravaSplitRows(workout.polar.splits);
  return (
    <div className="strava-data">
      <p style={{ margin: "2px 0" }}><strong>❤️ Dados do Polar</strong></p>
      {polarDataLines(workoutTotalKm(workout), workout.polar).map((line) => (
        <p className="muted" key={line} style={{ margin: "2px 0" }}>{line}</p>
      ))}
      {!!splitRows.length && (
        <div className="strava-splits">
          <p style={{ margin: "2px 0 6px" }}><strong>Parciais por km</strong></p>
          {splitRows.map((row, index) => (
            <div key={index} className="strava-split">
              <span className="muted strava-split-label">{row.label}</span>
              <span className="strava-split-bar">
                <span style={{ width: `${row.widthPercent}%` }} />
              </span>
              <span className="strava-split-pace">
                {row.paceLabel}
                {row.avgHeartRate ? <span className="muted"> · {row.avgHeartRate} bpm</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Gráfico de linha simples (SVG), sem biblioteca: pontos + valores. */
function EvolutionLineChart({ records, values, format, invert, color, ariaLabel }: {
  records: EvolutionRecord[];
  values: (number | undefined)[];
  format: (value: number) => string;
  invert?: boolean;
  color: string;
  ariaLabel: string;
}) {
  const present = records
    .map((record, index) => ({ record, value: values[index] }))
    .filter((item): item is { record: EvolutionRecord; value: number } => Boolean(item.value));
  if (!present.length) return null;
  const points = chartPoints(present.map((item) => item.value), invert);
  return (
    <div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={ariaLabel}
        style={{ width: "100%", height: 170, display: "block" }}>
        {[12, 50, 88].map((y) => (
          <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="var(--border)" strokeWidth="0.4" />
        ))}
        {points.length > 1 && (
          <polyline fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"
            points={points.map((point) => `${point.x},${point.y}`).join(" ")} />
        )}
        {points.map((point, index) => (
          <circle key={present[index].record.id} cx={point.x} cy={point.y} r="2.2" fill={color} stroke="#05070a" strokeWidth="0.6">
            <title>{`${present[index].record.label} · ${present[index].record.title}: ${format(present[index].value)}`}</title>
          </circle>
        ))}
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }} className="muted">
        <span>Primeiro: <strong>{format(present[0].value)}</strong> ({present[0].record.label})</span>
        {present.length > 1 && (
          <span>Último: <strong>{format(present[present.length - 1].value)}</strong> ({present[present.length - 1].record.label})</span>
        )}
      </div>
    </div>
  );
}

/**
 * Evolução do aluno para o treinador (e para o próprio aluno):
 * distância e pace médio dos feedbacks reais, em gráfico e lista.
 */
function EvolutionCharts({ student, workouts }: { student: Student; workouts: Workout[] }) {
  const [period, setPeriod] = useState<"treino" | EvolutionPeriod>("semana");
  const summary = summarizeEvolution(student, workouts);
  const { records } = summary;
  // Por treino, por semana ou por mês: nos dois últimos, distância somada
  // do período e pace médio ponderado pela distância.
  const chartRecords = period === "treino" ? records : aggregateEvolution(records, period);
  const distanceRecords = chartRecords.filter((record) => record.km);
  const maxKm = Math.max(...distanceRecords.map((record) => record.km || 0), 0);
  if (!records.length) {
    return (
      <div className="notice" role="status">
        <h3>Ainda sem dados de evolução de {student.name}</h3>
        <p className="muted">
          O gráfico aparece quando o aluno registrar um treino como <strong>feito</strong> ou{" "}
          <strong>adaptado</strong> preenchendo a <strong>distância real</strong> e o{" "}
          <strong>pace médio</strong> no feedback — ou importando o arquivo do relógio, que
          preenche os dois sozinho. Com 1 registro já dá para ver o ponto; a comparação
          (evolução) aparece a partir do segundo.
        </p>
      </div>
    );
  }
  return (
    <div className="grid">
      <div className="actions" role="tablist" aria-label="Período do gráfico de evolução" style={{ marginTop: 0 }}>
        {([["treino", "Por treino"], ["semana", "Semana"], ["mes", "Mês"]] as const).map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={period === value}
            className={period === value ? "btn primary small" : "btn small"}
            onClick={() => setPeriod(value)}>{label}</button>
        ))}
        <span className="muted">
          {period === "treino"
            ? "Cada ponto/barra é um treino registrado."
            : period === "semana"
              ? "Distância somada da semana e pace médio ponderado pela distância."
              : "Distância somada do mês e pace médio ponderado pela distância."}
        </span>
      </div>
      {period !== "treino" && !chartRecords.length && (
        <p className="notice" role="status">
          Os registros de {student.name} ainda não têm data para agrupar por {period === "semana" ? "semana" : "mês"}.
          Veja em <strong>Por treino</strong>; os próximos feedbacks já entram com data.
        </p>
      )}
      <div className="grid cards">
        <article className="card"><p className="muted">Treinos registrados</p><p className="metric yellow">{summary.sessions}</p><p className="muted">com distância e/ou pace</p></article>
        <article className="card"><p className="muted">Distância total</p><p className="metric blue">{formatKm(summary.totalKm)}</p><p className="muted">{summary.longestKm ? `maior treino: ${formatKm(summary.longestKm)}` : "sem distância registrada"}</p></article>
        <article className="card"><p className="muted">Melhor pace médio</p><p className="metric">{summary.bestPaceSeconds ? formatPace(summary.bestPaceSeconds) : "—"}</p><p className="muted">{summary.latestPaceSeconds ? `último: ${formatPace(summary.latestPaceSeconds)}` : "sem pace registrado"}</p></article>
        <article className="card"><p className="muted">Variação do pace</p>
          <p className="metric yellow">{summary.paceDeltaSeconds === undefined ? "—" : `${summary.paceDeltaSeconds > 0 ? "+" : ""}${summary.paceDeltaSeconds}s/km`}</p>
          <p className="muted">{summary.paceDeltaSeconds === undefined ? "precisa de 2 registros com pace" : summary.paceDeltaSeconds < 0 ? "mais rápido que no primeiro registro" : summary.paceDeltaSeconds > 0 ? "mais lento que no primeiro registro" : "igual ao primeiro registro"}</p>
        </article>
      </div>
      <div className="grid two">
        <article className="card">
          <h3>📈 Evolução do pace médio</h3>
          <p className="muted">Pace menor é mais rápido: a linha <strong>subindo</strong> é o aluno melhorando.</p>
          {chartRecords.some((record) => record.paceSeconds) ? (
            <EvolutionLineChart records={chartRecords} values={chartRecords.map((record) => record.paceSeconds)}
              format={(value) => formatPace(value)} invert color="var(--yellow)"
              ariaLabel={`Gráfico de evolução do pace médio de ${student.name}`} />
          ) : <p className="muted">Nenhum pace médio registrado ainda. Peça para o aluno preencher o pace no feedback ou importar do relógio.</p>}
        </article>
        <article className="card">
          <h3>📏 Distância {period === "treino" ? "de cada treino" : period === "semana" ? "por semana" : "por mês"}</h3>
          <p className="muted">{period === "treino" ? "Distância real registrada em cada treino feito/adaptado." : "Soma da distância real dos treinos do período."}</p>
          {distanceRecords.length ? (
            <>
              <div className="bars" aria-label={`Gráfico de distância por treino de ${student.name}`} style={{ overflowX: "auto" }}>
                {distanceRecords.slice(-14).map((record) => (
                  <div className="bar-wrap" key={record.id} style={{ minWidth: 44 }}>
                    <strong>{formatKm(record.km || 0)}</strong>
                    <div className="bar" style={{ height: `${Math.max(14, ((record.km || 0) / maxKm) * 110)}px` }} />
                    <span>{record.label}</span>
                  </div>
                ))}
              </div>
              {distanceRecords.length > 14 && <p className="muted">Mostrando os 14 períodos mais recentes de {distanceRecords.length} com distância.</p>}
            </>
          ) : <p className="muted">Nenhuma distância real registrada ainda. Peça para o aluno preencher a distância no feedback ou importar do relógio.</p>}
        </article>
      </div>
      <article className="card">
        <h3>Registros (do mais recente para o mais antigo)</h3>
        <div className="list">
          {[...records].reverse().slice(0, 12).map((record) => (
            <div className="row" key={record.id}>
              <div><h4>{record.title}</h4><p className="muted">{record.label}</p></div>
              <strong>{[record.km ? formatKm(record.km) : "", record.paceSeconds ? formatPace(record.paceSeconds) : ""].filter(Boolean).join(" · ")}</strong>
            </div>
          ))}
        </div>
        {records.length === 1 && <p className="muted">Só 1 registro por enquanto: o próximo treino registrado já mostra a evolução.</p>}
      </article>
    </div>
  );
}

function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function inviteWhatsAppLink(student: Student, inviteLink: string, billing: BillingSettings): string {
  const phone = (student.phone || "").replace(/\D/g, "");
  const firstName = student.name.trim().split(/\s+/)[0] || student.name;
  const message = buildInviteWhatsAppMessage(firstName, student.email, inviteLink, billing);
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

const emptyHealthForm = { birthDate: "", injuryHistory: "", healthConditions: "", weightKg: "", heightCm: "", bodyFatPercent: "" };

function healthFormFromStudent(student?: Student) {
  const num = (value?: number) => value ? String(value).replace(".", ",") : "";
  return {
    birthDate: student?.birthDate || "",
    injuryHistory: student?.injuryHistory || "",
    healthConditions: student?.healthConditions || "",
    weightKg: num(student?.weightKg),
    heightCm: num(student?.heightCm),
    bodyFatPercent: num(student?.bodyFatPercent),
  };
}

function HealthFields({ form, onChange }: {
  form: typeof emptyHealthForm;
  onChange: (form: typeof emptyHealthForm) => void;
}) {
  const weight = parseDecimalInput(form.weightKg);
  let height = parseDecimalInput(form.heightCm);
  if (height !== null && Number.isFinite(height) && height >= 1 && height <= 2.5) height = Math.round(height * 100);
  const bmi = calculateBmi(weight, height);
  return (
    <fieldset className="form" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend><strong>Ficha de saúde</strong> <span className="muted">(opcional, só aluno e treinador veem)</span></legend>
      <label>Data de nascimento (opcional, para o lembrete de aniversário)
        <input type="date" value={form.birthDate} max={todayInSaoPaulo()} onChange={(e) => onChange({ ...form, birthDate: e.target.value })} />
      </label>
      {form.birthDate && birthdayLabel(form.birthDate, todayInSaoPaulo()) && (
        <p className="muted">{birthdayLabel(form.birthDate, todayInSaoPaulo())}</p>
      )}
      <label>Histórico de lesão
        <textarea placeholder="Ex.: tendinite no joelho direito em 2024, já recuperado" value={form.injuryHistory} onChange={(e) => onChange({ ...form, injuryHistory: e.target.value })} />
      </label>
      <label>Doenças ou condições de saúde
        <textarea placeholder="Ex.: asma leve, pressão alta controlada, diabetes" value={form.healthConditions} onChange={(e) => onChange({ ...form, healthConditions: e.target.value })} />
      </label>
      <div className="form-row">
        <label>Peso (kg)<input inputMode="decimal" placeholder="Ex.: 72,5" value={form.weightKg} onChange={(e) => onChange({ ...form, weightKg: e.target.value })} /></label>
        <label>Altura (cm)<input inputMode="decimal" placeholder="Ex.: 175" value={form.heightCm} onChange={(e) => onChange({ ...form, heightCm: e.target.value })} /></label>
        <label>Gordura corporal (%)<input inputMode="decimal" placeholder="Ex.: 15" value={form.bodyFatPercent} onChange={(e) => onChange({ ...form, bodyFatPercent: e.target.value })} /></label>
      </div>
      {bmi && <p className="muted">IMC calculado: <strong>{formatHealthNumber(bmi)}</strong></p>}
    </fieldset>
  );
}

interface PixCharge {
  studentId: string;
  studentName: string;
  amount: number;
  payload: string;
  source: "direto" | "asaas";
  referenceLabel: string;
  qrImageBase64?: string;
}

function PixQrCode({ payload }: { payload: string }) {
  const path = useMemo(() => {
    try {
      const qr = qrcode(0, "M");
      qr.addData(payload);
      qr.make();
      const count = qr.getModuleCount();
      let d = "";
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
        }
      }
      return { d, count };
    } catch {
      return null;
    }
  }, [payload]);
  if (!path) return null;
  return (
    <svg
      role="img"
      aria-label="QR Code do Pix da mensalidade"
      viewBox={`-2 -2 ${path.count + 4} ${path.count + 4}`}
      style={{ width: 220, maxWidth: "100%", height: "auto", background: "#fff", borderRadius: 12 }}
    >
      <rect x={-2} y={-2} width={path.count + 4} height={path.count + 4} fill="#fff" />
      <path d={path.d} fill="#111" />
    </svg>
  );
}

function PixChargeCard({ charge, onCopy, onNotifyPaid, notifyBusy, notified }: {
  charge: PixCharge;
  onCopy: (text: string, label: string) => void;
  onNotifyPaid?: () => void;
  notifyBusy?: boolean;
  notified?: boolean;
}) {
  return (
    <div className="notice" style={{ marginTop: 16 }}>
      <h3>Pix da mensalidade de {charge.referenceLabel} — {formatBRL(charge.amount)}</h3>
      <p className="muted">
        {charge.source === "direto"
          ? <>Pague para <strong>{COACH_PIX_RECEIVER_NAME}</strong> ({COACH_PIX_CITY}/RS) usando o QR Code,
            o código copia e cola ou a chave Pix <strong>{COACH_PIX_KEY_DISPLAY}</strong>. Depois avise o treinador
            para ele conferir na conta e liberar seu acesso.</>
          : <>Pague usando o QR Code ou o código copia e cola. A confirmação chega automaticamente pelo Asaas.</>}
      </p>
      <div style={{ display: "flex", justifyContent: "center", margin: "12px 0" }}>
        {charge.qrImageBase64
          ? (
            // QR Code devolvido pelo Asaas como imagem.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${charge.qrImageBase64}`} alt="QR Code do Pix da mensalidade" width={220} height={220} style={{ maxWidth: "100%", height: "auto", background: "#fff", borderRadius: 12 }} />
          )
          : <PixQrCode payload={charge.payload} />}
      </div>
      <label className="form">Pix copia e cola
        <textarea readOnly rows={4} value={charge.payload} onFocus={(event) => event.target.select()} />
      </label>
      <div className="actions" style={{ marginTop: 10 }}>
        <button type="button" className="btn primary small" onClick={() => onCopy(charge.payload, "Código Pix copiado. Cole no app do seu banco para pagar.")}>
          Copiar código Pix
        </button>
        {charge.source === "direto" && (
          <button type="button" className="btn small" onClick={() => onCopy(COACH_PIX_KEY_DISPLAY, "Chave Pix copiada.")}>
            Copiar chave Pix
          </button>
        )}
        {onNotifyPaid && charge.source === "direto" && (
          <button type="button" className="btn blue small" disabled={notifyBusy || notified} onClick={onNotifyPaid}>
            {notified ? "Treinador avisado" : notifyBusy ? "Avisando..." : "Já paguei, avisar o treinador"}
          </button>
        )}
      </div>
    </div>
  );
}

function initialWorkouts(students: Student[]): Workout[] {
  return students.flatMap((student) =>
    generateCycle({ student }).workouts.filter((workout) => workout.week === 1),
  );
}

function demoMessages(): ChatMessage[] {
  const now = Date.now();
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  return [
    { id: "msg-demo-1", studentId: demoStudents[0].id, senderRole: "coach", body: "Oi! Vi seu treino de sábado, mandou muito bem. Segue o plano que o pace vem.", createdAt: iso(180), readAt: iso(170) },
    { id: "msg-demo-2", studentId: demoStudents[0].id, senderRole: "student", body: "Obrigada, professor! No longo posso levar gel ou só água?", createdAt: iso(30), readAt: null },
  ];
}

function ChatThread({ thread, myRole, otherName }: {
  thread: ChatMessage[];
  myRole: "coach" | "student";
  otherName: string;
}) {
  if (!thread.length) {
    return <p className="muted">Nenhuma mensagem ainda. Escreva a primeira abaixo.</p>;
  }
  return (
    <div className="chat-thread" aria-label={`Conversa com ${otherName}`}>
      {thread.map((message) => {
        const mine = message.senderRole === myRole;
        return (
          <div key={message.id} className={`chat-bubble ${mine ? "mine" : "theirs"}`}>
            <p>{message.body}</p>
            <span className="chat-meta">
              {mine ? "Você" : otherName} · {formatMessageTime(message.createdAt)}
              {mine && message.readAt ? " · lida" : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const emptyRaceForm: RaceFormInput = {
  name: "", raceDate: "", distanceKm: "", goalTime: "", location: "", priority: "principal", notes: "",
};

function raceFormFromRace(race: StudentRace): RaceFormInput {
  return {
    name: race.name,
    raceDate: race.raceDate,
    distanceKm: String(race.distanceKm).replace(".", ","),
    goalTime: race.goalTime || "",
    location: race.location || "",
    priority: race.priority,
    notes: race.notes || "",
  };
}

function demoRaces(): StudentRace[] {
  const inDays = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return toISODate(date);
  };
  return [
    {
      id: "prova-demo-1", studentId: demoStudents[0].id, name: "Meia Maratona de Taquara (demo)",
      raceDate: inDays(35), distanceKm: 21.1, goalTime: "1h45", location: "Taquara/RS", priority: "principal",
    },
    {
      id: "prova-demo-2", studentId: demoStudents[0].id, name: "Corrida de 10 km da cidade (demo)",
      raceDate: inDays(14), distanceKm: 10, priority: "secundaria",
    },
  ];
}

function RaceFields({ form, onChange }: {
  form: RaceFormInput;
  onChange: (form: RaceFormInput) => void;
}) {
  return (
    <>
      <label>Nome da prova
        <input required placeholder="Ex.: Meia Maratona de Taquara" value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} />
      </label>
      <div className="form-row">
        <label>Data da prova
          <input type="date" required value={form.raceDate} onChange={(e) => onChange({ ...form, raceDate: e.target.value })} />
        </label>
        <label>Distância (km)
          <input inputMode="decimal" required placeholder="Ex.: 21,1" value={form.distanceKm} onChange={(e) => onChange({ ...form, distanceKm: e.target.value })} />
        </label>
        <label>Tempo alvo (opcional)
          <input placeholder="Ex.: 1h45 ou 45:00" value={form.goalTime} onChange={(e) => onChange({ ...form, goalTime: e.target.value })} />
        </label>
      </div>
      <div className="form-row">
        <label>Local (opcional)
          <input placeholder="Ex.: Taquara/RS" value={form.location} onChange={(e) => onChange({ ...form, location: e.target.value })} />
        </label>
        <label>Prioridade
          <select value={form.priority} onChange={(e) => onChange({ ...form, priority: e.target.value as RaceFormInput["priority"] })}>
            <option value="principal">Prova principal (alvo do ciclo)</option>
            <option value="secundaria">Prova secundária</option>
          </select>
        </label>
      </div>
      <label>Observações (opcional)
        <textarea placeholder="Ex.: prova com muita lomba, quero só completar bem" value={form.notes} onChange={(e) => onChange({ ...form, notes: e.target.value })} />
      </label>
    </>
  );
}

function RaceRow({ race, isTarget, onEdit, onDelete, busy }: {
  race: StudentRace;
  isTarget?: boolean;
  onEdit: (race: StudentRace) => void;
  onDelete: (race: StudentRace) => void;
  busy?: boolean;
}) {
  const goalPace = goalPaceLabel(race);
  return (
    <div className="row">
      <div>
        <h3>{isTarget ? "🎯 " : ""}{race.name}</h3>
        <p className="muted">
          {formatDistanceKm(race.distanceKm)} km · {formatRaceDate(race.raceDate)} ({raceCountdownLabel(race.raceDate)})
          {race.location ? ` · ${race.location}` : ""} · {racePriorityLabel[race.priority].toLowerCase()}
        </p>
        {race.goalTime && <p className="muted">Tempo alvo: {race.goalTime}{goalPace ? ` (${goalPace})` : ""}</p>}
        {race.notes && <p className="muted">{race.notes}</p>}
        {isTarget && <p className="muted"><strong>Prova alvo:</strong> os próximos ciclos são montados mirando esta prova.</p>}
      </div>
      <div className="actions">
        <button type="button" className="btn small" onClick={() => onEdit(race)}>Editar</button>
        <button type="button" className="btn small danger" disabled={busy} onClick={() => onDelete(race)}>Apagar</button>
      </div>
    </div>
  );
}

export default function Home() {
  const [configured, setConfigured] = useState(isSupabaseConfigured());
  const [role, setRole] = useState<Role>(null);
  const [view, setView] = useState<View>("painel");
  const [students, setStudents] = useState<Student[]>(configured ? [] : demoStudents);
  const [workouts, setWorkouts] = useState<Workout[]>(() => configured ? [] : initialWorkouts(demoStudents));
  const [alerts, setAlerts] = useState<CoachAlert[]>(configured ? [] : demoAlerts);
  const [selectedStudentId, setSelectedStudentId] = useState(configured ? "" : demoStudents[0].id);
  const [currentStudentId, setCurrentStudentId] = useState(configured ? "" : demoStudents[0].id);
  const [draft, setDraft] = useState<CycleDraft | null>(null);
  const [pdfImport, setPdfImport] = useState<(PdfImportResult & { fileName: string }) | null>(null);
  const [pushState, setPushState] = useState<PushButtonState>("sem-suporte");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushConfigMessage, setPushConfigMessage] = useState("");
  const [pendingPushView, setPendingPushView] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "student-invite" | "visitor-invite">("login");
  const [signupName, setSignupName] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  // Convite de aluno aguardando vínculo depois do login (aluno que já
  // tinha conta e voltou). Fica guardado durante entrar/recuperar senha
  // e só é gasto quando o banco vincula.
  const [pendingInviteCode, setPendingInviteCode] = useState("");
  const [existingAccount, setExistingAccount] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [csvPreview, setCsvPreview] = useState<CsvImportResult | null>(null);
  const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState("");
  const [accountForm, setAccountForm] = useState<{ studentId: string; password: string; show: boolean } | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountNotice, setAccountNotice] = useState<{ studentId: string; text: string; ok: boolean } | null>(null);
  const [provisionalPassword, setProvisionalPassword] = useState(false);
  const [myPasswordForm, setMyPasswordForm] = useState({ current: "", next: "", confirm: "" });
  const [myPasswordBusy, setMyPasswordBusy] = useState(false);
  const [myPasswordNotice, setMyPasswordNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [studentForm, setStudentForm] = useState({
    name: "", email: "", phone: "", cpf: "", monthlyFee: "85", frequency: 3 as Frequency, goal: "", level: "intermediário" as Student["level"],
    z1: "6'15–5'35", z2: "5'30–5'05", z3: "5'00–4'40", z4: "4'34–4'21", z5: "≤4'20",
    ...emptyHealthForm,
  });
  const [healthForm, setHealthForm] = useState(emptyHealthForm);
  const [birthdaySetupMessage, setBirthdaySetupMessage] = useState("");
  const birthdayEnsuredRef = useRef("");
  const syncReconciledRef = useRef(false);
  // Sincronização Strava (piloto): estado vindo do servidor, sem token aqui.
  const [stravaStatus, setStravaStatus] = useState<{
    configured: boolean; setupMissing?: boolean; message?: string; connected: boolean;
    lastSyncAt?: string | null;
    activities: { id: string; localDate: string; distanceKm: number; avgPaceSeconds?: number; avgHeartRate?: number; matchKind: string; workoutId?: string; workoutScheduledOn?: string; effort?: number; pain?: string; comment?: string }[];
  } | null>(null);
  const [stravaLinkChoice, setStravaLinkChoice] = useState<Record<string, string>>({});
  const [stravaBusy, setStravaBusy] = useState(false);
  const [stravaNotice, setStravaNotice] = useState("");
  const stravaSyncedRef = useRef(false);
  // Sincronização Garmin: estado vindo do servidor, sem token aqui.
  const [garminStatus, setGarminStatus] = useState<{
    configured: boolean; setupMissing?: boolean; message?: string; connected: boolean;
    canExport?: boolean; exportSetupMissing?: boolean; exportMessage?: string;
    lastSyncAt?: string | null;
    activities: { id: string; localDate: string; distanceKm: number; avgPaceSeconds?: number; avgHeartRate?: number; matchKind: string; workoutId?: string; workoutScheduledOn?: string; effort?: number; pain?: string; comment?: string }[];
  } | null>(null);
  const [garminLinkChoice, setGarminLinkChoice] = useState<Record<string, string>>({});
  const [garminBusy, setGarminBusy] = useState(false);
  const [garminNotice, setGarminNotice] = useState("");
  const [garminExportResults, setGarminExportResults] = useState<GarminExportResultLine[]>([]);
  const garminSyncedRef = useRef(false);
  // Sincronização Polar: estado vindo do servidor, sem token aqui.
  const [polarStatus, setPolarStatus] = useState<{
    configured: boolean; setupMissing?: boolean; message?: string; connected: boolean;
    lastSyncAt?: string | null;
    activities: { id: string; localDate: string; distanceKm: number; avgPaceSeconds?: number; avgHeartRate?: number; matchKind: string; workoutId?: string; workoutScheduledOn?: string; effort?: number; pain?: string; comment?: string }[];
  } | null>(null);
  const [polarLinkChoice, setPolarLinkChoice] = useState<Record<string, string>>({});
  const [polarBusy, setPolarBusy] = useState(false);
  const [polarNotice, setPolarNotice] = useState("");
  const polarSyncedRef = useRef(false);
  // Feedback da corrida avulsa (prova fora da planilha): formulário
  // aberto na própria atividade do Strava/Garmin.
  const [avulsaForm, setAvulsaForm] = useState<{
    source: "strava" | "garmin" | "polar"; activityId: string; effort: number; pain: string; comment: string;
  } | null>(null);
  const [avulsaBusy, setAvulsaBusy] = useState(false);
  // Corrigir status direto no cartão do treino (pendente/feito/
  // adaptado/não feito), mesmo se o aluno colocou errado.
  const [statusBusyId, setStatusBusyId] = useState("");
  const [statusNotice, setStatusNotice] = useState("");
  // Avulsas do aluno selecionado, para o treinador ver o feedback.
  const [coachAvulsas, setCoachAvulsas] = useState<{
    id: string; source: "strava" | "garmin" | "polar"; localDate: string; distanceKm: number;
    avgHeartRate?: number; effort?: number; pain?: string; comment?: string;
  }[]>([]);
  // Feedback do treinador no cartão do treino feito (ao lado de
  // Editar/Excluir em Treinos do aluno), sem sair para Mensagens.
  const [coachComments, setCoachComments] = useState<CoachWorkoutComment[]>([]);
  const [coachCommentsAvailable, setCoachCommentsAvailable] = useState<boolean | null>(null);
  const [coachCommentForm, setCoachCommentForm] = useState<{
    key: string; target: CoachCommentTarget; studentId: string; text: string;
  } | null>(null);
  const [coachCommentBusy, setCoachCommentBusy] = useState(false);
  const [coachCommentNotice, setCoachCommentNotice] = useState<{ key: string; text: string; ok: boolean } | null>(null);
  const [zoneCalcMessage, setZoneCalcMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [feedback, setFeedback] = useState({
    workoutId: "", status: "feito" as WorkoutStatus, actualKm: "", pace: "", effort: 7, pain: "", comment: "",
  });
  // Confirmação visível para o aluno ao enviar o feedback: fica na tela
  // até ele fechar ou navegar, e a tela rola até ela no celular.
  const [feedbackSuccess, setFeedbackSuccess] = useState("");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [pixCharge, setPixCharge] = useState<PixCharge | null>(null);
  const [paidNoticeKey, setPaidNoticeKey] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(configured ? [] : demoMessages());
  const [messagesAvailable, setMessagesAvailable] = useState<boolean | null>(configured ? null : true);
  const [myProfileId, setMyProfileId] = useState("");
  const [openConversationId, setOpenConversationId] = useState("");
  const [messageDraft, setMessageDraft] = useState("");
  const [messageBusy, setMessageBusy] = useState(false);
  const [messagesLoadError, setMessagesLoadError] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [races, setRaces] = useState<StudentRace[]>(configured ? [] : demoRaces());
  const [racesAvailable, setRacesAvailable] = useState<boolean | null>(configured ? null : true);
  const [raceForm, setRaceForm] = useState<RaceFormInput>(emptyRaceForm);
  const [editingRaceId, setEditingRaceId] = useState<string | null>(null);
  const [raceBusy, setRaceBusy] = useState(false);
  const [partners, setPartners] = useState<Partner[]>(configured ? [] : demoPartners);
  const [partnersAvailable, setPartnersAvailable] = useState<boolean | null>(configured ? null : true);
  const [partnerForm, setPartnerForm] = useState<PartnerForm>(emptyPartnerForm);
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [partnerBusy, setPartnerBusy] = useState(false);
  const [deletePartnerId, setDeletePartnerId] = useState<string | null>(null);
  // Erro/sucesso da parceria dentro da própria aba Consultas: o aviso
  // geral fica no topo da página e, no celular, o treinador salvando
  // no formulário lá embaixo não via que não tinha salvado.
  const [partnerNotice, setPartnerNotice] = useState("");
  const [partnerError, setPartnerError] = useState("");
  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);
  const [workoutFilter, setWorkoutFilter] = useState<PublishedWorkoutFilter>("todos");
  const [workoutEditForm, setWorkoutEditForm] = useState<PublishedWorkoutEditInput>({
    title: "", scheduledOn: "", distanceKm: "", description: "",
  });
  const [workoutEditBusy, setWorkoutEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [deleteConfirmPassword, setDeleteConfirmPassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteWorkoutsOpen, setDeleteWorkoutsOpen] = useState(false);
  const [deleteWorkoutsConfirmPassword, setDeleteWorkoutsConfirmPassword] = useState("");
  const [deleteWorkoutsBusy, setDeleteWorkoutsBusy] = useState(false);
  // Excluir só a planilha ativa (hoje em diante, pendente e sem feedback),
  // mantendo feitos/feedback/evolução/ranking, para pôr outra planilha.
  const [deleteActivePlanOpen, setDeleteActivePlanOpen] = useState(false);
  const [deleteActivePlanBusy, setDeleteActivePlanBusy] = useState(false);
  const [deleteActivePlanDone, setDeleteActivePlanDone] = useState<{ studentId: string; count: number } | null>(null);
  // Excluir um treino só (o dia que sobra na semana do aluno).
  const [deleteWorkoutTargetId, setDeleteWorkoutTargetId] = useState<string | null>(null);
  const [deleteWorkoutBusy, setDeleteWorkoutBusy] = useState(false);
  // Cobrança da mensalidade: ativa a partir da data configurada (padrão
  // janeiro de 2027) e vencimento no dia configurado (padrão 10). Antes do
  // início, ninguém é cobrado nem bloqueado por mensalidade.
  const [billingSettings, setBillingSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [billingSettingsAvailable, setBillingSettingsAvailable] = useState<boolean | null>(configured ? null : true);
  const [billingForm, setBillingForm] = useState({
    billingStartDate: DEFAULT_BILLING_SETTINGS.billingStartDate,
    dueDay: String(DEFAULT_BILLING_SETTINGS.dueDay),
  });
  const [billingBusy, setBillingBusy] = useState(false);
  // Vencimento por aluno específico (Pagamentos): texto digitado,
  // salvando e confirmação dentro do cartão do aluno.
  const [dueDayForm, setDueDayForm] = useState<Record<string, string>>({});
  const [dueDayBusyId, setDueDayBusyId] = useState("");
  const [dueDayMessage, setDueDayMessage] = useState<Record<string, string>>({});
  // Avisos automáticos de mensalidade: estado do WhatsApp oficial e
  // registro do que já saiu neste ciclo, para conferir em Pagamentos.
  const [whatsappAutoConfigured, setWhatsappAutoConfigured] = useState<boolean | null>(null);
  const [billingNotices, setBillingNotices] = useState<
    { id: string; studentId: string; kind: BillingNoticeKind; channel: BillingNoticeChannel; status: string; sentAt: string | null; error: string | null }[]
  >([]);
  const [billingNoticesAvailable, setBillingNoticesAvailable] = useState<boolean | null>(null);
  // Aluno tocou "Já paguei" e aguarda conferência (studentId -> data).
  const [paidReportedByStudent, setPaidReportedByStudent] = useState<Record<string, string>>({});
  // Meta e prazo da Criação de treinos: ele coloca a meta (5, 10, 21,
  // 42 km ou outro valor) e em quantos meses o aluno se prepara; o
  // rascunho sai do período inteiro, ancorado na média do último mês.
  const [goalKmText, setGoalKmText] = useState("");
  const [goalMonthsText, setGoalMonthsText] = useState("");
  const [goalStartDate, setGoalStartDate] = useState("");
  // Fim da planilha (opcional): preenchido, manda no período gerado
  // (ex.: só o resto de dezembro), por cima dos meses de preparação.
  const [goalEndDate, setGoalEndDate] = useState("");
  // Pedido escrito na descrição (ex.: "crie novo treino para 30 dias
  // tirando base na última planilha só melhorando conforme a evolução
  // que ele teve"): interpretado aqui no app, sem IA externa.
  const [creationRequestText, setCreationRequestText] = useState("");
  // Copiar treino de outro aluno: origem e planilha/ciclo escolhidos;
  // o destino é o aluno já selecionado na Criação de treinos.
  const [copySourceStudentId, setCopySourceStudentId] = useState("");
  const [copyPlanId, setCopyPlanId] = useState("");
  // Foco da preparação e data da meta (mês/ano): aluno que não liga
  // para pace evolui na distância; data preenchida manda no prazo.
  const [goalFocus, setGoalFocus] = useState<GoalFocus>("distancia");
  const [goalDateText, setGoalDateText] = useState("");
  const [goalPrefillKey, setGoalPrefillKey] = useState("");
  // Nível usado nesta criação: vem do cadastro, trocável aqui sem
  // apagar o cadastro. "Hoje corre até" pré-preenche pelo maior
  // treino do último mês e Jefferson pode corrigir.
  const [creationLevel, setCreationLevel] = useState<{ studentId: string; level: Student["level"] } | null>(null);
  const [currentKmText, setCurrentKmText] = useState("");
  const [currentKmTouched, setCurrentKmTouched] = useState(false);
  const [neverRan, setNeverRan] = useState(false);
  // Professor visitante: convites gerados pelo treinador e, para quem
  // entra como visitante, se o acesso está bloqueado. A área dele usa
  // só dados fictícios (visitorDemoData), sem consultar tabelas reais.
  const [visitorInvites, setVisitorInvites] = useState<VisitorInvite[]>([]);
  const [visitorAccess, setVisitorAccess] = useState<Record<string, string>>({});
  const [visitorAvailable, setVisitorAvailable] = useState<boolean | null>(null);
  const [visitorForm, setVisitorForm] = useState({ name: "", email: "" });
  const [visitorBusy, setVisitorBusy] = useState(false);
  const [visitorLink, setVisitorLink] = useState("");
  const [visitorBlocked, setVisitorBlocked] = useState(false);
  const visitorDemo = useMemo(() => visitorDemoData(), []);

  useEffect(() => {
    if (!feedbackSuccess) return;
    document.getElementById("feedback-postado")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [feedbackSuccess]);

  const selectedStudent = students.find((student) => student.id === selectedStudentId) || students[0];
  // Corridas avulsas (prova fora da planilha) do aluno selecionado,
  // com o feedback que ele postou. Só treinador; visitante demo não
  // consulta tabela real. Sem as colunas do feedback, lista o resumo.
  useEffect(() => {
    if (view !== "treinos" || role !== "coach" || !configured || !selectedStudent) {
      setCoachAvulsas([]);
      return;
    }
    let cancelled = false;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const load = async (table: "strava_activities" | "garmin_activities" | "polar_activities", source: "strava" | "garmin" | "polar") => {
      const withFeedback = await supabase.from(table)
        .select("id, local_date, distance_km, avg_heart_rate, effort, pain, comment")
        .eq("student_id", selectedStudent.id).eq("match_kind", "avulso")
        .order("local_date", { ascending: false }).limit(10);
      const rows = withFeedback.error
        ? (await supabase.from(table)
          .select("id, local_date, distance_km, avg_heart_rate")
          .eq("student_id", selectedStudent.id).eq("match_kind", "avulso")
          .order("local_date", { ascending: false }).limit(10)).data
        : withFeedback.data;
      return ((rows || []) as Record<string, any>[]).map((row) => ({
        id: row.id, source, localDate: String(row.local_date).slice(0, 10),
        distanceKm: Number(row.distance_km || 0),
        avgHeartRate: row.avg_heart_rate != null ? Number(row.avg_heart_rate) : undefined,
        effort: row.effort ?? undefined, pain: row.pain || undefined,
        comment: row.comment || undefined,
      }));
    };
    void Promise.all([load("strava_activities", "strava"), load("garmin_activities", "garmin"), load("polar_activities", "polar")])
      .then(([strava, garmin, polar]) => {
        if (!cancelled) {
          setCoachAvulsas([...strava, ...garmin, ...polar].sort((a, b) => b.localDate.localeCompare(a.localDate)));
        }
      })
      .catch(() => { if (!cancelled) setCoachAvulsas([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, role, configured, selectedStudent?.id]);
  const currentStudent = students.find((student) => student.id === currentStudentId) || students[0];
  const ranking = useMemo(() => rankStudents(students), [students]);
  const rankingMonthLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", month: "long",
  }).format(new Date());
  // Lista completa do ranking vinda do servidor: o aluno só carrega o
  // próprio cadastro, então sem isto o ranking dele tinha só ele.
  // Vem só nome, contagem e sequência dos colegas (0 inclusive).
  const [serverRanking, setServerRanking] = useState<
    { name: string; completedWorkouts: number; streak: number; position: number; isSelf: boolean }[] | null
  >(null);
  const [rankingLoading, setRankingLoading] = useState(false);
  const filteredStudents = useMemo(() => {
    const term = normalizeSearch(studentSearch);
    if (!term) return students;
    return students.filter((student) => normalizeSearch(student.name).includes(term));
  }, [students, studentSearch]);
  const todayISO = todayInSaoPaulo();
  const billingActive = isBillingActive(billingSettings, todayISO);
  const billingCycle = billingCycleState(billingSettings, todayISO, false);
  const billingSchedule = billingScheduleDates(billingCycle.dueDate);
  // Ciclo do aluno logado, com o dia próprio dele (tela Mensalidade).
  const myBillingSettings = studentBillingSettings(billingSettings, currentStudent?.billingDueDay);
  const myBillingCycle = studentBillingCycleState(billingSettings, currentStudent?.billingDueDay, todayISO, false);
  const myBillingSchedule = billingScheduleDates(myBillingCycle.dueDate);
  // Estado do WhatsApp automático e avisos já enviados neste ciclo,
  // para Jefferson conferir em Pagamentos. Só treinador; visitante não
  // consulta tabela real nenhuma.
  useEffect(() => {
    if (view !== "pagamentos" || role !== "coach") return;
    let cancelled = false;
    fetch("/api/config", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => { if (!cancelled) setWhatsappAutoConfigured(Boolean(data?.whatsappConfigured)); })
      .catch(() => { if (!cancelled) setWhatsappAutoConfigured(false); });
    if (!configured) { setBillingNoticesAvailable(true); return; }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const noticeMonths = [
      ...new Set([
        billingCycle.referenceMonth,
        ...students.map(
          (student) =>
            studentBillingCycleState(billingSettings, student.billingDueDay, todayISO, false).referenceMonth,
        ),
      ]),
    ];
    supabase
      .from("billing_notices")
      .select("id, student_id, kind, channel, status, sent_at, error")
      .in("reference_month", noticeMonths)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { setBillingNoticesAvailable(false); setBillingNotices([]); return; }
        setBillingNoticesAvailable(true);
        setBillingNotices((data || []).map((row) => ({
          id: row.id,
          studentId: row.student_id,
          kind: row.kind as BillingNoticeKind,
          channel: row.channel as BillingNoticeChannel,
          status: row.status,
          sentAt: row.sent_at,
          error: row.error,
        })));
      });
    return () => { cancelled = true; };
    // billingCycle.referenceMonth muda com as configurações salvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, role, configured, billingCycle.referenceMonth]);

  const paidCount = billingActive ? students.filter((student) => student.paymentStatus === "pago").length : 0;
  const overdueCount = billingActive
    ? students.filter((student) => !student.manualBlock && ["atrasado", "bloqueado"].includes(student.paymentStatus)).length
    : 0;
  const todayBilling = billingCycle;
  const coachUnreadMessages = countUnread(messages, "student");
  const studentUnreadMessages = currentStudent ? countUnread(messages, "coach", currentStudent.id) : 0;
  const conversationSummaries = useMemo(
    () => summarizeConversations(messages, students.map((student) => student.id)),
    [messages, students],
  );
  const openConversationStudent = students.find((student) => student.id === openConversationId);
  const selectedStudentRaces = selectedStudent ? racesForStudent(races, selectedStudent.id) : [];
  const selectedTargetRace = nextTargetRace(selectedStudentRaces);
  const currentStudentRaces = currentStudent ? racesForStudent(races, currentStudent.id) : [];
  const currentTargetRace = nextTargetRace(currentStudentRaces);
  // Aluno só vê a semana atual (segunda a domingo); no domingo já abre a
  // semana seguinte, mesmo com o ciclo do mês inteiro publicado.
  const studentWeekWorkouts = currentStudent ? visibleStudentWorkouts(workouts, currentStudent.id) : [];
  // No formulário de feedback entram também os pendentes dos últimos 7 dias
  // que já saíram da semana visível (longão de sábado, prova de domingo),
  // para o aluno ainda conseguir registrar na segunda.
  const studentFeedbackWorkouts = currentStudent ? feedbackStudentWorkouts(workouts, currentStudent.id) : [];
  // "Como foi o último mês" do aluno escolhido, do feedback real.
  const selectedMonthAnalysis = useMemo(
    () => (selectedStudent ? analyzeLastMonth(workouts, selectedStudent.id, todayISO) : null),
    [workouts, selectedStudent, todayISO],
  );
  const goalInput = validateGoalInput(goalKmText, goalMonthsText, goalDateText, goalStartDate || todayISO);
  const creationRequest = parseCreationRequest(creationRequestText);
  const hasCreationRequest = Boolean(creationRequestText.trim());
  // Duração escrita no pedido manda no período e mostra o fim calculado.
  const requestEndDate = creationRequest.durationDays
    ? planEndFromDuration(goalStartDate || todayISO, creationRequest.durationDays)
    : "";
  const effectiveGoalEndDate = requestEndDate || goalEndDate;
  const planPeriod = validatePlanPeriod(goalStartDate || todayISO, effectiveGoalEndDate);
  const hasPlanEnd = Boolean(effectiveGoalEndDate.trim());
  const selectedLastPlan = selectedStudent ? lastPlanStats(workouts, selectedStudent.id, todayISO) : null;
  const selectedActivePlan = selectedStudent
    ? activePlanSummary(workouts, selectedStudent.id, todayISO)
    : { count: 0, rangeLabel: "" };
  const creationStudents = creationEligibleStudents(students);
  const copySourceStudent =
    creationStudents.find((student) => student.id === copySourceStudentId && student.id !== selectedStudent?.id) ||
    creationStudents.find((student) => student.id !== selectedStudent?.id);
  const copyPlanOptions = copySourceStudent ? studentPlanOptions(workouts, copySourceStudent.id) : [];
  const selectedCopyPlan = copyPlanOptions.find((plan) => plan.id === copyPlanId) || copyPlanOptions[0];
  // Zonas recalculadas pela análise do último mês: o rascunho já usa as
  // novas, mas o cadastro só muda quando Jefferson aprova e publica.
  const selectedZoneAdjustment = useMemo(
    () => (selectedStudent && selectedMonthAnalysis
      ? adjustZonesFromMonth(selectedStudent.zones, selectedMonthAnalysis)
      : null),
    [selectedStudent, selectedMonthAnalysis],
  );
  const goalWeeks = goalInput.months ? goalInput.months * 4 : null;
  const selectedCreationLevel: Student["level"] =
    creationLevel && selectedStudent && creationLevel.studentId === selectedStudent.id
      ? creationLevel.level
      : selectedStudent?.level || "intermediário";
  const currentKmInput = parseDecimalInput(currentKmText);
  const currentKmValue = neverRan
    ? 0
    : currentKmInput !== null && Number.isFinite(currentKmInput) && currentKmInput >= 0 && currentKmInput <= 100
      ? currentKmInput
      : null;

  // Prova alvo em Minhas provas pré-preenche meta e prazo (sem apagar a
  // prova); Jefferson pode trocar os valores antes de gerar.
  useEffect(() => {
    if (!selectedStudent) return;
    const key = `${selectedStudent.id}:${selectedTargetRace?.id || "sem-prova"}`;
    if (goalPrefillKey === key) return;
    setGoalPrefillKey(key);
    setGoalStartDate(todayInSaoPaulo());
    setGoalEndDate("");
    setCreationRequestText("");
    if (selectedTargetRace) {
      setGoalKmText(String(selectedTargetRace.distanceKm).replace(".", ","));
      setGoalMonthsText(String(monthsUntilRace(selectedTargetRace.raceDate, todayInSaoPaulo())));
      setGoalDateText(selectedTargetRace.raceDate.slice(0, 7));
    } else {
      setGoalKmText("");
      setGoalMonthsText("");
      setGoalDateText("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStudent?.id, selectedTargetRace?.id]);

  useEffect(() => {
    if (currentKmTouched) return;
    const biggest = selectedMonthAnalysis?.current.biggestKm;
    setCurrentKmText(biggest ? String(biggest).replace(".", ",") : "");
  }, [currentKmTouched, selectedMonthAnalysis?.current.biggestKm, selectedStudent?.id]);

  useEffect(() => {
    if ((role === "student" || role === "paused") && currentStudent) setHealthForm(healthFormFromStudent(currentStudent));
    // Só quando troca o aluno logado, para não apagar o que ele está digitando.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, currentStudentId]);

  // Se as variáveis do Supabase só existem no servidor (cadastradas na
  // hospedagem depois da construção), busca a configuração pública e sai
  // do modo demonstração sem precisar reconstruir o app.
  useEffect(() => {
    if (configured) return;
    let cancelled = false;
    loadRuntimeConfig().then((ok) => {
      if (!ok || cancelled) return;
      setStudents([]);
      setWorkouts([]);
      setAlerts([]);
      setMessages([]);
      setMessagesAvailable(null);
      setRaces([]);
      setRacesAvailable(null);
      setSelectedStudentId("");
      setCurrentStudentId("");
      setConfigured(true);
    });
    return () => {
      cancelled = true;
    };
  }, [configured]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const convite = params.get("convite");
    if (convite) {
      setInviteCode(convite);
      setPendingInviteCode(convite);
      try { window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, convite); } catch { /* segue só no estado */ }
      setAuthMode("student-invite");
      setNotice("Convite recebido. Crie sua senha com o mesmo e-mail que o treinador cadastrou. Se você já teve conta no app, toque em “Já tenho conta neste e-mail” e entre com a senha antiga.");
    } else {
      // Volta da recuperação de senha sem o convite na URL: recupera o
      // convite guardado neste aparelho para vincular depois de entrar.
      try {
        const savedInvite = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
        if (savedInvite) {
          setInviteCode(savedInvite);
          setPendingInviteCode(savedInvite);
        }
      } catch { /* sem armazenamento, o link do convite continua valendo */ }
    }
    if (window.location.hash.includes("type=recovery")) {
      setRecoveryMode(true);
      setNotice("Crie uma nova senha para voltar a entrar no app.");
    }
    const conviteProfessor = params.get("convite-professor");
    if (conviteProfessor) {
      setInviteCode(conviteProfessor);
      setAuthMode("visitor-invite");
      setNotice("Convite de professor visitante recebido. Crie sua senha com o mesmo e-mail do convite: o acesso é só para visualizar o app com dados de demonstração.");
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    // Toque no aviso push com o app fechado abre /?view=...; a tela
    // certa é aplicada depois do login, conforme o papel de quem entra.
    const pushView = pushViewFromUrl(window.location.search);
    if (pushView) setPendingPushView(pushView);
    if (!configured) {
      try {
        const saved = window.localStorage.getItem("yesplay-demo-v1");
        if (saved) {
          const parsed = JSON.parse(saved) as { students?: Student[]; workouts?: Workout[]; alerts?: CoachAlert[]; messages?: ChatMessage[]; races?: StudentRace[] };
          if (parsed.students?.length) setStudents(parsed.students);
          if (parsed.workouts?.length) setWorkouts(parsed.workouts);
          if (parsed.alerts?.length) setAlerts(parsed.alerts);
          if (parsed.messages?.length) setMessages(parsed.messages);
          if (parsed.races?.length) setRaces(parsed.races);
        }
      } catch {
        // Demonstração continua com os dados fictícios embutidos.
      }
    }
  }, [configured]);

  useEffect(() => {
    if (!configured) {
      window.localStorage.setItem("yesplay-demo-v1", JSON.stringify({ students, workouts, alerts, messages, races }));
    }
  }, [alerts, configured, messages, races, students, workouts]);

  function enterDemo(nextRole: Exclude<Role, null>) {
    setError("");
    setRole(nextRole);
    if (nextRole === "coach") setView("painel");
    if (nextRole === "student") {
      setCurrentStudentId(demoStudents[0].id);
      setView("semana");
    }
    if (nextRole === "blocked") {
      const blocked = students.find((student) => student.paymentStatus === "bloqueado") || students[3];
      setCurrentStudentId(blocked.id);
      setView("pagamento");
    }
  }

  // Login junto nas rotas de API (IA, WhatsApp, cobrança): o servidor
  // confere o papel e recusa professor visitante e chamada sem login.
  async function authHeaders(): Promise<Record<string, string>> {
    const supabase = getSupabaseBrowserClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session
      ? { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }
      : { "Content-Type": "application/json" };
  }

  // Treinador cria/reseta a conta do aluno com senha provisória (outra
  // opção além do convite). A senha não é enviada automaticamente:
  // ele passa ao aluno pelo canal dele e o aluno troca depois no app.
  async function saveStudentAccount(student: Student) {
    if (!accountForm || accountForm.studentId !== student.id || accountBusy) return;
    const invalid = validateProvisionalPassword(accountForm.password);
    if (invalid) { setAccountNotice({ studentId: student.id, text: invalid, ok: false }); return; }
    if (!window.confirm(`Criar/resetar a conta de ${student.name} (${student.email}) com esta senha provisória? Se ele já tinha senha, a antiga para de funcionar. Treinos e histórico não mudam.`)) return;
    setAccountBusy(true);
    setAccountNotice(null);
    try {
      const response = await fetch("/api/students/account", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ studentId: student.id, password: accountForm.password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setAccountNotice({ studentId: student.id, text: data.message || "Não deu para criar/resetar a conta agora. Nada foi alterado; tente de novo.", ok: false });
        return;
      }
      setStudents((current) => current.map((item) => item.id === student.id ? { ...item, profileId: item.profileId || "vinculado" } : item));
      setAccountForm(null);
      setAccountNotice({ studentId: student.id, text: data.message || "Conta pronta. Passe a senha provisória ao aluno.", ok: true });
    } catch {
      setAccountNotice({ studentId: student.id, text: "Não deu para criar/resetar a conta agora. Confira a internet e tente de novo.", ok: false });
    } finally {
      setAccountBusy(false);
    }
  }

  // Aluno troca a própria senha dentro do app (vale para sair da
  // provisória criada pelo treinador). Confere a senha atual entrando
  // de novo antes de trocar.
  async function changeMyPassword(event: FormEvent) {
    event.preventDefault();
    if (myPasswordBusy) return;
    const invalid = validateProvisionalPassword(myPasswordForm.next);
    if (invalid) { setMyPasswordNotice({ text: invalid.replace("provisória", "nova"), ok: false }); return; }
    if (myPasswordForm.next !== myPasswordForm.confirm) {
      setMyPasswordNotice({ text: "A confirmação não bate com a nova senha. Digite as duas iguais.", ok: false });
      return;
    }
    setMyPasswordBusy(true);
    setMyPasswordNotice(null);
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
      const { data: userData } = await supabase.auth.getUser();
      const myEmail = userData.user?.email;
      if (!myEmail) throw new Error("Não identifiquei seu login. Saia e entre de novo.");
      const { error: checkError } = await supabase.auth.signInWithPassword({ email: myEmail, password: myPasswordForm.current });
      if (checkError) {
        setMyPasswordNotice({ text: "Senha atual incorreta. Confira e tente de novo.", ok: false });
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({
        password: myPasswordForm.next,
        data: { must_change_password: false },
      });
      if (updateError) throw updateError;
      setProvisionalPassword(false);
      setMyPasswordForm({ current: "", next: "", confirm: "" });
      setMyPasswordNotice({ text: "Senha trocada. Da próxima vez, entre com a nova senha.", ok: true });
    } catch (caught) {
      setMyPasswordNotice({ text: translateAuthError(caught as { message?: string }, "Não deu para trocar a senha agora. Tente de novo em instantes."), ok: false });
    } finally {
      setMyPasswordBusy(false);
    }
  }

  // Ao abrir o Ranking como aluno, busca a lista completa no servidor.
  useEffect(() => {
    if (!configured || role !== "student" || view !== "ranking") return;
    let cancelled = false;
    setRankingLoading(true);
    void (async () => {
      try {
        const response = await fetch("/api/ranking", { headers: await authHeaders() });
        const data = await response.json().catch(() => ({}));
        if (!cancelled && response.ok && Array.isArray(data.rows)) {
          setServerRanking(data.rows);
        }
      } catch {
        // Sem a lista do servidor, a tela mostra o que já tem carregado.
      } finally {
        if (!cancelled) setRankingLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role, view]);

  // ---- Notificações push no celular (como WhatsApp) ----
  // Cada aparelho ativa uma vez no botão. O disparo é do servidor, que
  // confere o evento no banco; aqui só avisamos que ele aconteceu.
  // Falha de push nunca trava feedback, mensagem ou edição já salvos.
  async function notifyPush(type: string, id?: string) {
    if (!configured) return;
    try {
      await fetch("/api/push/dispatch", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ type, id }),
      });
    } catch {
      // Aviso é best-effort: o evento já está salvo no app.
    }
  }

  // Lembrete de aniversário de hoje: a régua diária das 9h avisa com o
  // app fechado; abrir o painel também garante, sem duplicar alerta/push.
  async function ensureBirthdays(reloadAlerts = false) {
    if (!configured) return;
    try {
      const response = await fetch("/api/birthdays/ensure", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (data.setupMissing) setBirthdaySetupMessage(data.message || BIRTHDAY_SETUP_MESSAGE);
      else if (response.ok) setBirthdaySetupMessage("");
      if (reloadAlerts && data.created > 0) await loadStudentsFromSupabase();
    } catch {
      // Lembrete é best-effort aqui; a régua diária continua valendo.
    }
  }

  function pushEnvironment() {
    const supported =
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as { standalone?: boolean }).standalone);
    return {
      supported,
      permission: supported ? Notification.permission : "default",
      isIOS: isIOSDevice(navigator.userAgent, navigator.maxTouchPoints),
      standalone,
    };
  }

  async function refreshPushState() {
    if (!configured) return;
    const env = pushEnvironment();
    let hasSubscription = false;
    if (env.supported && env.permission === "granted") {
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          hasSubscription = true;
          // Permissão já concedida: sincroniza a assinatura ao entrar,
          // para trocar de aparelho/login não deixar aviso órfão.
          await fetch("/api/push/subscribe", {
            method: "POST",
            headers: await authHeaders(),
            body: JSON.stringify({ subscription: subscription.toJSON() }),
          }).catch(() => undefined);
        }
      } catch {
        // Sem assinatura legível, o botão de ativar resolve.
      }
    }
    setPushState(pushButtonState({ ...env, subscribed: hasSubscription }));
    if (role === "coach") {
      // Só o treinador vê o motivo técnico se o envio não estiver
      // configurado (SQL ou segredo na Cloudflare); aluno não vê erro cru.
      try {
        const response = await fetch("/api/push/config", { headers: await authHeaders() });
        const data = await response.json().catch(() => ({}));
        setPushConfigMessage(response.ok ? "" : data.message || "");
      } catch {
        setPushConfigMessage("");
      }
    }
  }

  async function enablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    setError("");
    try {
      const env = pushEnvironment();
      if (!env.supported) {
        setPushState(pushButtonState({ ...env, subscribed: false }));
        return;
      }
      // Permissão só depois do toque no botão, nunca ao abrir o app.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushState("negado");
        return;
      }
      const configResponse = await fetch("/api/push/config", { headers: await authHeaders() });
      const config = await configResponse.json().catch(() => ({}));
      if (!configResponse.ok || !config.publicKey) {
        setPushConfigMessage(
          role === "coach"
            ? config.message || "Notificações ainda não configuradas no servidor."
            : "As notificações ainda estão sendo ativadas pelo treinador. Tente de novo mais tarde; os avisos continuam dentro do app.",
        );
        setPushState("ativar");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidPublicKeyToBytes(config.publicKey) as BufferSource,
      });
      const saveResponse = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      });
      const saved = await saveResponse.json().catch(() => ({}));
      if (!saveResponse.ok) {
        setPushConfigMessage(
          role === "coach"
            ? saved.message || "Não consegui ativar as notificações neste aparelho."
            : "Não consegui ativar as notificações neste aparelho. Tente de novo; os avisos continuam dentro do app.",
        );
        setPushState("ativar");
        return;
      }
      setPushConfigMessage("");
      setPushState("ativado");
      setNotice(
        role === "coach"
          ? "🔔 Notificações ativadas neste aparelho. Feedback de aluno, mensagem, já paguei, novo aluno e aniversário vão avisar na tela do celular, mesmo com o app fechado."
          : "🔔 Notificações ativadas neste aparelho. Recado do treinador e treino atualizado vão avisar na tela do celular, mesmo com o app fechado.",
      );
    } catch {
      setPushConfigMessage("Não consegui ativar as notificações neste aparelho. Confira se o app está aberto pelo atalho da tela inicial e tente de novo.");
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: await authHeaders(),
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        }).catch(() => undefined);
        await subscription.unsubscribe().catch(() => undefined);
      }
      setPushState("ativar");
      setNotice("Notificações desativadas neste aparelho. Os avisos continuam dentro do app.");
    } finally {
      setPushBusy(false);
    }
  }

  // ---- Sincronização Strava (piloto) ----
  // Aluno conecta uma vez; treino feito entra sozinho e, casando com o
  // planejado do dia, marca feito sempre. Aqui só chamamos o servidor:
  // token nunca passa pelo navegador.
  async function syncStrava(backfillDays = 0) {
    if (!configured) return;
    try {
      const response = await fetch("/api/strava/sync", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ backfillDays }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setStravaStatus(data);
        if (data.imported > 0 || data.fixed > 0) {
          setStravaNotice(
            data.matched > 0
              ? `🏃 ${data.matched} treino(s) do Strava sincronizado(s) e marcado(s) como feito. Complete esforço e dor em Como foi o treino?`
              : "🏃 Atividade do Strava sincronizada e guardada na sua evolução.",
          );
          await loadStudentsFromSupabase();
        } else if (data.message) {
          setStravaNotice(data.message);
        }
      }
    } catch {
      // Sem rede agora: a próxima abertura confere de novo.
    }
  }

  // Atividade avulsa (sem treino na planilha naquele dia, ex.: correu
  // em dia trocado): aluno vincula na mão a um treino pendente da
  // semana e ele marca feito com o resumo do Strava.
  async function linkStravaActivity(activityId: string, workoutId: string) {
    if (!configured || !workoutId) return;
    setStravaBusy(true);
    try {
      const response = await fetch("/api/strava/link", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ activityId, workoutId }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.activities) setStravaStatus(data);
      setStravaNotice(data.message || (response.ok
        ? "🏃 Atividade vinculada ao treino da planilha."
        : "Não deu para vincular agora. Tente de novo."));
      if (response.ok) await loadStudentsFromSupabase();
    } catch {
      setStravaNotice("Não deu para vincular agora. Confira a internet e tente de novo.");
    }
    setStravaBusy(false);
  }

  async function connectStrava() {
    setStravaBusy(true);
    setStravaNotice("");
    try {
      const response = await fetch("/api/strava/connect", {
        method: "POST", headers: await authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      setStravaNotice(data.message || "Não deu para começar a conexão com o Strava. Tente de novo.");
      if (data.setupMissing) setStravaStatus({ configured: false, setupMissing: true, connected: false, activities: [], message: data.message });
    } catch {
      setStravaNotice("Não deu para começar a conexão com o Strava. Confira a internet e tente de novo.");
    }
    setStravaBusy(false);
  }

  async function disconnectStrava() {
    setStravaBusy(true);
    try {
      const response = await fetch("/api/strava/disconnect", {
        method: "POST", headers: await authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setStravaStatus((current) => current ? { ...current, connected: false } : current);
        setStravaNotice(data.message || "Strava desconectado.");
      } else {
        setStravaNotice(data.message || "Não deu para desconectar agora. Tente de novo.");
      }
    } catch {
      setStravaNotice("Não deu para desconectar agora. Tente de novo.");
    }
    setStravaBusy(false);
  }

  // Volta do Strava (?strava=conectado/erro) e conferência ao abrir o
  // app como reserva do aviso automático.
  useEffect(() => {
    if (!configured || role !== "student" || stravaSyncedRef.current) return;
    stravaSyncedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const result = params.get("strava");
    if (result === "conectado") {
      setStravaNotice("✅ Strava conectado! Seus treinos feitos entram sozinhos no app a partir de hoje.");
      setView("semana");
    } else if (result === "erro") {
      setStravaNotice(params.get("stravaMensagem") || "A conexão com o Strava não foi concluída.");
      setView("semana");
    }
    if (result) window.history.replaceState(null, "", window.location.pathname);
    void syncStrava();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);

  // ---- Sincronização Garmin ----
  // Aluno conecta uma vez; a Garmin envia o treino feito por push e,
  // casando com o planejado do dia, marca feito sempre. Sem as chaves
  // no servidor, o cartão aparece como "em preparação".
  async function syncGarmin() {
    if (!configured) return;
    try {
      const response = await fetch("/api/garmin/sync", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.activities) {
        setGarminStatus(data);
        if (data.matched > 0) {
          setGarminNotice(`⌚ ${data.matched} treino(s) do Garmin sincronizado(s) e marcado(s) como feito. Complete esforço e dor em Como foi o treino?`);
          await loadStudentsFromSupabase();
        } else if (data.fixed > 0) {
          await loadStudentsFromSupabase();
        }
      }
    } catch {
      // Sem rede agora: a próxima abertura confere de novo.
    }
  }

  async function linkGarminActivity(activityId: string, workoutId: string) {
    if (!configured || !workoutId) return;
    setGarminBusy(true);
    try {
      const response = await fetch("/api/garmin/link", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ activityId, workoutId }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.activities) setGarminStatus(data);
      setGarminNotice(data.message || (response.ok
        ? "⌚ Atividade vinculada ao treino da planilha."
        : "Não deu para vincular agora. Tente de novo."));
      if (response.ok) await loadStudentsFromSupabase();
    } catch {
      setGarminNotice("Não deu para vincular agora. Confira a internet e tente de novo.");
    }
    setGarminBusy(false);
  }

  // Feedback da corrida avulsa (prova/corrida fora da planilha):
  // esforço, dor e comentário na própria atividade sincronizada,
  // sem virar treino planejado e sem contar no ranking.
  async function saveAvulsaFeedback() {
    if (!configured || !avulsaForm || avulsaBusy) return;
    setAvulsaBusy(true);
    const setNotice = avulsaForm.source === "garmin" ? setGarminNotice : avulsaForm.source === "polar" ? setPolarNotice : setStravaNotice;
    try {
      const response = await fetch(`/api/${avulsaForm.source}/feedback`, {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({
          activityId: avulsaForm.activityId,
          effort: avulsaForm.effort,
          pain: avulsaForm.pain,
          comment: avulsaForm.comment,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.activities) {
        if (avulsaForm.source === "garmin") setGarminStatus(data);
        else if (avulsaForm.source === "polar") setPolarStatus(data);
        else setStravaStatus(data);
      }
      setNotice(data.message || (response.ok
        ? "Feedback da corrida avulsa salvo."
        : "Não deu para salvar o feedback agora. Tente de novo."));
      if (response.ok) setAvulsaForm(null);
    } catch {
      setNotice("Não deu para salvar o feedback agora. Confira a internet e tente de novo.");
    }
    setAvulsaBusy(false);
  }

  function renderAvulsaFeedback(
    source: "strava" | "garmin" | "polar",
    activity: { id: string; localDate: string; effort?: number; pain?: string; comment?: string },
  ) {
    const race = raceOnActivityDate(currentStudentRaces, activity.localDate);
    const open = avulsaForm?.source === source && avulsaForm.activityId === activity.id;
    return (
      <div style={{ marginTop: 6 }}>
        {race && <p className="muted">🏁 Dia da sua prova: {race.name}</p>}
        <p className="muted"><strong>{avulsaFeedbackLabel(activity)}</strong></p>
        {!open && (
          <div className="actions" style={{ marginTop: 8 }}>
            <button type="button" className="btn small" onClick={() => setAvulsaForm({
              source, activityId: activity.id,
              effort: activity.effort || 7, pain: activity.pain || "", comment: activity.comment || "",
            })}>
              {activity.effort ? "Editar esforço e dor" : "Completar esforço e dor"}
            </button>
          </div>
        )}
        {open && avulsaForm && (
          <div className="form" style={{ marginTop: 8 }}>
            <label>Esforço percebido: {avulsaForm.effort}/10
              <input type="range" min="1" max="10" value={avulsaForm.effort}
                onChange={(e) => setAvulsaForm({ ...avulsaForm, effort: Number(e.target.value) })} />
            </label>
            <label>Dor ou desconforto
              <input placeholder="Ex.: joelho direito leve" value={avulsaForm.pain}
                onChange={(e) => setAvulsaForm({ ...avulsaForm, pain: e.target.value })} />
            </label>
            <label>Comentário
              <textarea placeholder="Conta como foi a prova/corrida, o que sentiu." value={avulsaForm.comment}
                onChange={(e) => setAvulsaForm({ ...avulsaForm, comment: e.target.value })} />
            </label>
            <div className="actions">
              <button type="button" className="btn primary small" disabled={avulsaBusy}
                onClick={() => void saveAvulsaFeedback()}>
                {avulsaBusy ? "Salvando…" : "Salvar feedback"}
              </button>
              <button type="button" className="btn small" disabled={avulsaBusy}
                onClick={() => setAvulsaForm(null)}>Cancelar</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Desvincular extra/prova que caiu em treino de outro dia (corrida
  // de domingo marcada no treino de segunda): treino volta a pendente,
  // corrida vira avulsa fora do ranking, feedback acompanha.
  async function unlinkSyncedActivity(
    source: "strava" | "garmin" | "polar",
    activity: { id: string; localDate: string; workoutScheduledOn?: string },
  ) {
    if (!configured || !activity.workoutScheduledOn) return;
    if (!window.confirm(unlinkConfirmationText(activity.localDate, activity.workoutScheduledOn))) return;
    const setBusy = source === "garmin" ? setGarminBusy : source === "polar" ? setPolarBusy : setStravaBusy;
    const setNotice = source === "garmin" ? setGarminNotice : source === "polar" ? setPolarNotice : setStravaNotice;
    setBusy(true);
    try {
      const response = await fetch(`/api/${source}/unlink`, {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ activityId: activity.id }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.activities) {
        if (source === "garmin") setGarminStatus(data);
        else if (source === "polar") setPolarStatus(data);
        else setStravaStatus(data);
      }
      setNotice(data.message || (response.ok
        ? "Corrida desvinculada: virou extra/prova, fora do ranking."
        : "Não deu para desvincular agora. Tente de novo."));
      if (response.ok) await loadStudentsFromSupabase();
    } catch {
      setNotice("Não deu para desvincular agora. Confira a internet e tente de novo.");
    }
    setBusy(false);
  }

  function renderUnlinkButton(
    source: "strava" | "garmin" | "polar",
    activity: { id: string; localDate: string; workoutId?: string; workoutScheduledOn?: string },
  ) {
    if (!activity.workoutId || !isMismatchedLink(activity.localDate, activity.workoutScheduledOn)) return null;
    const busy = source === "garmin" ? garminBusy : source === "polar" ? polarBusy : stravaBusy;
    return (
      <div style={{ marginTop: 8 }}>
        <p className="muted">
          ⚠️ Essa corrida é de {activity.localDate.slice(8, 10)}/{activity.localDate.slice(5, 7)},
          mas está vinculada ao treino de {activity.workoutScheduledOn!.slice(8, 10)}/{activity.workoutScheduledOn!.slice(5, 7)}.
          Se foi extra/prova, desvincula aqui:
        </p>
        <div className="actions" style={{ marginTop: 6 }}>
          <button type="button" className="btn small" disabled={busy}
            onClick={() => void unlinkSyncedActivity(source, activity)}>
            Desvincular — foi extra/prova
          </button>
        </div>
      </div>
    );
  }

  // Corrigir o status direto no cartão do treino, do jeito simples que
  // Jefferson pediu: opção Pendente ali no treino, mesmo se o aluno
  // colocou errado (ex.: prova de domingo marcada no treino de segunda).
  async function correctWorkoutStatus(workout: Workout, target: CorrectableStatus) {
    if (!configured || statusBusyId) return;
    if (!window.confirm(statusCorrectionConfirmation(target, workout.scheduledOn))) return;
    setStatusBusyId(workout.id);
    setStatusNotice("");
    try {
      const response = await fetch("/api/workouts/status", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ workoutId: workout.id, studentId: workout.studentId, status: target }),
      });
      const data = await response.json().catch(() => ({}));
      setStatusNotice(data.message || (response.ok
        ? "Status corrigido."
        : "Não deu para corrigir agora. Tente de novo."));
      if (response.ok) {
        await loadStudentsFromSupabase();
        if (role === "student") { void syncStrava(); void syncGarmin(); void syncPolar(); }
      }
    } catch {
      setStatusNotice("Não deu para corrigir agora. Confira a internet e tente de novo.");
    }
    setStatusBusyId("");
  }

  function renderStatusCorrection(workout: Workout) {
    if (!configured || workout.status === "pendente") return null;
    const busy = statusBusyId === workout.id;
    return (
      <div style={{ marginTop: 8 }}>
        <p className="muted">Colocou errado? Corrige o status aqui:</p>
        <div className="actions" style={{ marginTop: 6 }}>
          {CORRECTABLE_STATUSES.filter((status) => status !== workout.status).map((status) => (
            <button
              key={status}
              type="button"
              className={`btn small${status === "pendente" ? " primary" : ""}`}
              disabled={busy}
              onClick={() => void correctWorkoutStatus(workout, status)}
            >
              {busy ? "Corrigindo…" : statusCorrectionLabel(status)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Feedback do treinador nos treinos: carrega o que a leitura
  // protegida libera (treinador: alunos dele; aluno: só o próprio).
  // Visitante demo não consulta tabela real.
  async function loadCoachComments() {
    if (!configured || !role || role === "visitor") return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data, error: loadError } = await supabase
      .from("coach_workout_comments")
      .select("id, student_id, workout_id, activity_source, activity_id, body, created_at, updated_at")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (loadError) {
      setCoachCommentsAvailable(!isCoachCommentsTableMissing(loadError));
      if (isCoachCommentsTableMissing(loadError)) setCoachComments([]);
      return;
    }
    setCoachCommentsAvailable(true);
    setCoachComments((data || []).map((row) => ({
      id: row.id,
      studentId: row.student_id,
      workoutId: row.workout_id,
      activitySource: row.activity_source,
      activityId: row.activity_id,
      body: row.body,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })));
  }

  useEffect(() => {
    if (configured && role && role !== "visitor") void loadCoachComments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);

  async function saveCoachComment() {
    if (!configured || !coachCommentForm || coachCommentBusy) return;
    const { key, target, studentId, text } = coachCommentForm;
    if (!text.trim()) {
      setCoachCommentNotice({ key, text: "Escreva o feedback antes de salvar.", ok: false });
      return;
    }
    setCoachCommentBusy(true);
    setCoachCommentNotice(null);
    try {
      const response = await fetch("/api/workouts/coach-comment", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({
          action: "save",
          studentId,
          workoutId: target.kind === "workout" ? target.workoutId : undefined,
          source: target.kind === "activity" ? target.source : undefined,
          activityId: target.kind === "activity" ? target.activityId : undefined,
          text,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.setupMissing) setCoachCommentsAvailable(false);
        setCoachCommentNotice({ key, text: data.message || "Não deu para salvar o feedback agora. Nada foi alterado; tente de novo.", ok: false });
        return;
      }
      await loadCoachComments();
      void loadMessages();
      if (data.messageId) void notifyPush("mensagem", data.messageId);
      setCoachCommentForm(null);
      setCoachCommentNotice({ key, text: data.message || "Feedback salvo no treino.", ok: true });
    } catch {
      setCoachCommentNotice({ key, text: "Não deu para salvar o feedback agora. Confira a internet e tente de novo.", ok: false });
    }
    setCoachCommentBusy(false);
  }

  async function deleteCoachComment() {
    if (!configured || !coachCommentForm || coachCommentBusy) return;
    const { key, target, studentId } = coachCommentForm;
    if (!window.confirm("Apagar seu feedback deste treino? Ele sai do cartão do aluno e de Mensagens.")) return;
    setCoachCommentBusy(true);
    setCoachCommentNotice(null);
    try {
      const response = await fetch("/api/workouts/coach-comment", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({
          action: "delete",
          studentId,
          workoutId: target.kind === "workout" ? target.workoutId : undefined,
          source: target.kind === "activity" ? target.source : undefined,
          activityId: target.kind === "activity" ? target.activityId : undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setCoachCommentNotice({ key, text: data.message || "Não deu para apagar o feedback agora. Tente de novo.", ok: false });
        return;
      }
      await loadCoachComments();
      void loadMessages();
      setCoachCommentForm(null);
      setCoachCommentNotice({ key, text: data.message || "Feedback apagado.", ok: true });
    } catch {
      setCoachCommentNotice({ key, text: "Não deu para apagar o feedback agora. Confira a internet e tente de novo.", ok: false });
    }
    setCoachCommentBusy(false);
  }

  function renderCoachCommentBlock(target: CoachCommentTarget) {
    const comment = commentForTarget(coachComments, target);
    const key = coachCommentKey(target);
    const notice = coachCommentNotice?.key === key ? coachCommentNotice : null;
    if (!comment && !notice) return null;
    return (
      <div style={{ marginTop: 8 }}>
        {comment && (
          <p className="muted" style={{ margin: 0 }}>
            💬 <strong>Feedback do treinador</strong>
            {formatCoachCommentWhen(comment.updatedAt) ? ` · ${formatCoachCommentWhen(comment.updatedAt)}` : ""}
            <br />{comment.body}
          </p>
        )}
        {notice && (
          <p className={`notice ${notice.ok ? "success" : "error"}`} role="status" style={{ marginTop: 8 }}>
            {notice.text}
          </p>
        )}
      </div>
    );
  }

  function renderCoachCommentButton(target: CoachCommentTarget, studentId: string) {
    if (!configured || role !== "coach") return null;
    const key = coachCommentKey(target);
    const existing = commentForTarget(coachComments, target);
    const open = coachCommentForm?.key === key;
    return (
      <button
        type="button"
        className="btn small primary"
        onClick={() => {
          setCoachCommentNotice(null);
          setCoachCommentForm(open ? null : { key, target, studentId, text: existing?.body || "" });
        }}
      >
        {existing ? "Editar feedback" : "Dar feedback"}
      </button>
    );
  }

  function renderCoachCommentForm(target: CoachCommentTarget) {
    const key = coachCommentKey(target);
    if (!coachCommentForm || coachCommentForm.key !== key) return null;
    const existing = commentForTarget(coachComments, target);
    return (
      <div className="form" style={{ marginTop: 10 }}>
        <label>Seu feedback sobre este treino
          <textarea
            rows={3}
            placeholder="Ex.: Segurou bem o pace nas parciais. Semana que vem a gente sobe um pouco o longo."
            value={coachCommentForm.text}
            onChange={(e) => setCoachCommentForm({ ...coachCommentForm, text: e.target.value })}
          />
        </label>
        {coachCommentsAvailable === false && (
          <p className="muted">{COACH_COMMENT_SETUP_MESSAGE}</p>
        )}
        <p className="muted" style={{ margin: 0 }}>
          O aluno vê no cartão deste treino{existing ? " (editar não manda novo aviso)" : " e recebe o aviso em Mensagens"}.
        </p>
        <div className="actions" style={{ marginTop: 8 }}>
          <button type="button" className="btn primary small" disabled={coachCommentBusy}
            onClick={() => void saveCoachComment()}>
            {coachCommentBusy ? "Salvando…" : "Salvar feedback"}
          </button>
          <button type="button" className="btn small" disabled={coachCommentBusy}
            onClick={() => setCoachCommentForm(null)}>
            Cancelar
          </button>
          {existing && (
            <button type="button" className="btn small danger" disabled={coachCommentBusy}
              onClick={() => void deleteCoachComment()}>
              Apagar feedback
            </button>
          )}
        </div>
      </div>
    );
  }


  async function connectGarmin() {
    setGarminBusy(true);
    setGarminNotice("");
    try {
      const response = await fetch("/api/garmin/connect", {
        method: "POST", headers: await authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      setGarminNotice(data.message || "Não deu para começar a conexão com o Garmin. Tente de novo.");
      if (data.configured === false) setGarminStatus({ configured: false, connected: false, activities: [], message: data.message });
    } catch {
      setGarminNotice("Não deu para começar a conexão com o Garmin. Confira a internet e tente de novo.");
    }
    setGarminBusy(false);
  }

  async function disconnectGarmin() {
    setGarminBusy(true);
    try {
      const response = await fetch("/api/garmin/disconnect", {
        method: "POST", headers: await authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setGarminStatus((current) => current ? { ...current, connected: false, activities: [] } : current);
        setGarminNotice(data.message || "Garmin desconectado.");
      } else {
        setGarminNotice(data.message || "Não deu para desconectar agora. Tente de novo.");
      }
    } catch {
      setGarminNotice("Não deu para desconectar agora. Tente de novo.");
    }
    setGarminBusy(false);
  }

  async function exportGarmin() {
    setGarminBusy(true);
    setGarminNotice("");
    setGarminExportResults([]);
    try {
      const response = await fetch("/api/garmin/export", {
        method: "POST", headers: await authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (data.activities) setGarminStatus(data);
      setGarminExportResults(Array.isArray(data.results) ? data.results : []);
      setGarminNotice(data.message || (response.ok
        ? "⌚ Treinos enviados para o Garmin. Sincronize o relógio para eles aparecerem."
        : "Não deu para enviar agora. Tente de novo."));
    } catch {
      setGarminNotice("Não deu para enviar agora. Confira a internet e tente de novo.");
    }
    setGarminBusy(false);
  }

  // Volta do Garmin (?garmin=conectado/erro) e conferência ao abrir.
  useEffect(() => {
    if (!configured || role !== "student" || garminSyncedRef.current) return;
    garminSyncedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const result = params.get("garmin");
    if (result === "conectado") {
      setGarminNotice("✅ Garmin conectado! Seus treinos feitos entram sozinhos no app a partir de hoje.");
      setView("semana");
    } else if (result === "erro") {
      setGarminNotice(params.get("garminMensagem") || "A conexão com o Garmin não foi concluída.");
      setView("semana");
    }
    if (result) window.history.replaceState(null, "", window.location.pathname);
    void syncGarmin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);


  // ---- Sincronização Polar ----
  // Aluno conecta uma vez; o Polar avisa por webhook e, casando com o
  // planejado do dia, marca feito sempre. Sem as chaves no servidor, o
  // cartão aparece como "em preparação". A API pública do Polar é só
  // de leitura: a planilha não vai para o relógio.
  async function syncPolar() {
    if (!configured) return;
    try {
      const response = await fetch("/api/polar/sync", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.activities) {
        setPolarStatus(data);
        if (data.matched > 0) {
          setPolarNotice(`❤️ ${data.matched} treino(s) do Polar sincronizado(s) e marcado(s) como feito. Complete esforço e dor em Como foi o treino?`);
          await loadStudentsFromSupabase();
        } else if (data.fixed > 0) {
          await loadStudentsFromSupabase();
        }
      }
    } catch {
      // Sem rede agora: a próxima abertura confere de novo.
    }
  }

  async function linkPolarActivity(activityId: string, workoutId: string) {
    if (!configured || !workoutId) return;
    setPolarBusy(true);
    try {
      const response = await fetch("/api/polar/link", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ activityId, workoutId }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.activities) setPolarStatus(data);
      setPolarNotice(data.message || (response.ok
        ? "❤️ Atividade vinculada ao treino da planilha."
        : "Não deu para vincular agora. Tente de novo."));
      if (response.ok) await loadStudentsFromSupabase();
    } catch {
      setPolarNotice("Não deu para vincular agora. Confira a internet e tente de novo.");
    }
    setPolarBusy(false);
  }

  async function connectPolar() {
    setPolarBusy(true);
    setPolarNotice("");
    try {
      const response = await fetch("/api/polar/connect", {
        method: "POST", headers: await authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      setPolarNotice(data.message || "Não deu para começar a conexão com o Polar. Tente de novo.");
      if (data.configured === false || data.setupMissing) {
        setPolarStatus({ configured: false, setupMissing: Boolean(data.setupMissing), connected: false, activities: [], message: data.message });
      }
    } catch {
      setPolarNotice("Não deu para começar a conexão com o Polar. Confira a internet e tente de novo.");
    }
    setPolarBusy(false);
  }

  async function disconnectPolar() {
    setPolarBusy(true);
    try {
      const response = await fetch("/api/polar/disconnect", {
        method: "POST", headers: await authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setPolarStatus((current) => current ? { ...current, connected: false, activities: [] } : current);
        setPolarNotice(data.message || "Polar desconectado.");
      } else {
        setPolarNotice(data.message || "Não deu para desconectar agora. Tente de novo.");
      }
    } catch {
      setPolarNotice("Não deu para desconectar agora. Tente de novo.");
    }
    setPolarBusy(false);
  }

  // Volta do Polar (?polar=conectado/erro) e conferência ao abrir.
  useEffect(() => {
    if (!configured || role !== "student" || polarSyncedRef.current) return;
    polarSyncedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const result = params.get("polar");
    if (result === "conectado") {
      setPolarNotice("✅ Polar conectado! Seus treinos feitos entram sozinhos no app a partir de hoje.");
      setView("semana");
    } else if (result === "erro") {
      setPolarNotice(params.get("polarMensagem") || "A conexão com o Polar não foi concluída.");
      setView("semana");
    }
    if (result) window.history.replaceState(null, "", window.location.pathname);
    void syncPolar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);

  // Ao entrar (treinador/aluno), confere o estado do botão e sincroniza
  // a assinatura se a permissão já estiver concedida neste aparelho.
  useEffect(() => {
    if (configured && (role === "coach" || role === "student" || role === "blocked" || role === "paused")) {
      void refreshPushState();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);

  useEffect(() => {
    if (!configured || role !== "coach") return;
    const today = todayInSaoPaulo();
    if (birthdayEnsuredRef.current === today) return;
    birthdayEnsuredRef.current = today;
    void ensureBirthdays(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);

  // Ao abrir/recarregar como treinador, corrige treino com corrida do
  // Strava/Garmin já vinculada ao dia, mas preso em "pendente"
  // (Rodagem com Dados do Strava sem virar feito, 2026-12-28).
  // Corrigiu algo, recarrega a lista para o cartão já mostrar feito.
  useEffect(() => {
    if (!configured || role !== "coach" || syncReconciledRef.current) return;
    syncReconciledRef.current = true;
    void (async () => {
      try {
        const response = await fetch("/api/workouts/reconcile-sync", {
          method: "POST",
          headers: await authHeaders(),
          body: JSON.stringify({}),
        });
        const data = await response.json().catch(() => ({}));
        if (response.ok && data.fixed > 0) await loadStudentsFromSupabase();
      } catch {
        // Sem rede agora: a próxima abertura confere de novo.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);

  // Toque no aviso com o app já aberto: o service worker pede a tela.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; view?: string } | null;
      if (data?.type === "yesplay-open-view" && data.view) setPendingPushView(data.view);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  // Aplica a tela do aviso depois do login, só se o papel pode abrir.
  useEffect(() => {
    if (!pendingPushView || !role) return;
    const allowed: Record<string, View[]> = {
      coach: ["painel", "alertas", "mensagens"],
      student: ["semana", "mensagens", "pagamento"],
      paused: ["mensagens", "pagamento", "evolucao"],
      blocked: ["mensagens", "pagamento"],
      visitor: [],
    };
    if (allowed[role]?.includes(pendingPushView as View)) {
      setView(pendingPushView as View);
    }
    setPendingPushView("");
    if (window.location.search.includes("view=")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [pendingPushView, role]);

  async function loadMessages() {
    if (!configured) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data, error: loadError } = await supabase
      .from("messages")
      .select("id, student_id, sender_role, body, created_at, read_at")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (loadError) {
      if (isMessagesTableMissing(loadError)) {
        // Sem o SQL executado, a área de mensagens mostra aviso amigável,
        // mas a lista e o campo de escrever continuam visíveis.
        setMessagesAvailable(false);
        setMessagesLoadError("");
      } else {
        // Erro real do Supabase: mostra o motivo na própria área de
        // mensagens, sem esconder a lista nem o campo de escrever.
        setMessagesAvailable(true);
        setMessagesLoadError(`Não consegui carregar as mensagens: ${loadError.message}`);
      }
      return;
    }
    setMessagesAvailable(true);
    setMessagesLoadError("");
    setMessages((data || []).map((row) => ({
      id: row.id,
      studentId: row.student_id,
      senderRole: row.sender_role,
      body: row.body,
      createdAt: row.created_at,
      readAt: row.read_at,
    })).reverse());
  }

  async function markMessagesRead(studentId: string, receivedFrom: "coach" | "student") {
    setMessages((current) => current.map((message) =>
      message.studentId === studentId && message.senderRole === receivedFrom && !message.readAt
        ? { ...message, readAt: new Date().toISOString() }
        : message));
    if (!configured) return;
    const supabase = getSupabaseBrowserClient();
    await supabase?.from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("student_id", studentId)
      .eq("sender_role", receivedFrom)
      .is("read_at", null);
  }

  // Abre a conversa (nova ou existente) e leva a tela até o campo de
  // escrever. Sem isso, no celular a conversa abria abaixo da lista
  // inteira de alunos, fora da tela, e parecia que não abria.
  function openConversation(studentId: string) {
    setOpenConversationId(studentId);
    setMessageDraft("");
    setView("mensagens");
    requestAnimationFrame(() => {
      window.setTimeout(() => {
        document.getElementById("conversa-aberta")?.scrollIntoView({ behavior: "smooth", block: "start" });
        document.getElementById("mensagem-texto-treinador")?.focus({ preventScroll: true });
      }, 60);
    });
  }

  async function sendMessage(event: FormEvent, student: Student) {
    event.preventDefault();
    const body = messageDraft.trim();
    if (!body || messageBusy) return;
    if (body.length > 2000) {
      setError("Mensagem muito longa: no máximo 2000 caracteres.");
      return;
    }
    const senderRole = role === "coach" ? "coach" : "student";
    setMessageBusy(true);
    setError("");
    try {
      if (!configured) {
        setMessages((current) => [...current, {
          id: `msg-${Date.now()}`, studentId: student.id, senderRole, body,
          createdAt: new Date().toISOString(), readAt: null,
        }]);
        if (senderRole === "student") {
          setAlerts((current) => [{
            id: `mensagem-${Date.now()}`, studentId: student.id, studentName: student.name, kind: "mensagem" as const,
            message: `${student.name} mandou uma mensagem: ${messagePreview(body, 140)}`,
            when: "agora",
          }, ...current]);
        }
      } else {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        let profileId = myProfileId;
        if (!profileId) {
          const { data: auth } = await supabase.auth.getUser();
          profileId = auth.user?.id || "";
        }
        const coachId = senderRole === "coach" ? profileId : student.coachId;
        if (!profileId || !coachId) throw new Error("Não consegui identificar seu login. Saia e entre de novo para mandar mensagem.");
        const { data, error: insertError } = await supabase.from("messages").insert({
          student_id: student.id,
          coach_id: coachId,
          sender_role: senderRole,
          sender_profile_id: profileId,
          body,
        }).select("id, student_id, sender_role, body, created_at, read_at").single();
        if (insertError || !data) {
          if (isMessagesTableMissing(insertError)) {
            setMessagesAvailable(false);
            throw new Error("Mensagens ainda não ativadas. O treinador precisa executar o SQL yesplay-mensagens.sql no Supabase.");
          }
          throw new Error(`Não consegui enviar a mensagem: ${insertError?.message || "erro desconhecido"}`);
        }
        setMessagesAvailable(true);
        setMessages((current) => [...current.filter((message) => message.id !== data.id), {
          id: data.id, studentId: data.student_id, senderRole: data.sender_role,
          body: data.body, createdAt: data.created_at, readAt: data.read_at,
        }]);
        // Aviso na tela do celular de quem recebe, mesmo com o app fechado.
        void notifyPush("mensagem", data.id);
      }
      setMessageDraft("");
      setMessagesLoadError("");
      setNotice(senderRole === "coach"
        ? `Mensagem enviada para ${student.name}. Ela aparece como não lida para ele no app.`
        : "Mensagem enviada ao treinador. Ele recebe um alerta no painel.");
    } catch (caught) {
      const text = caught instanceof Error ? caught.message : "Não consegui enviar a mensagem.";
      setError(text);
      setMessagesLoadError(text);
    } finally {
      setMessageBusy(false);
    }
  }

  async function loadPartners(): Promise<Partner[] | null> {
    if (!configured || role === "visitor") return null;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return null;
    const { data, error: loadError } = await supabase
      .from("partner_consultations")
      .select("id, name, specialty, whatsapp, discount, sort_order")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (loadError) {
      setPartnersAvailable(!isPartnersTableMissing(loadError));
      if (!isPartnersTableMissing(loadError)) {
        setPartnerError(`Não consegui carregar as parcerias: ${loadError.message}`);
      }
      return null;
    }
    setPartnersAvailable(true);
    const loaded = (data || []).map((row) => ({
      id: row.id,
      name: row.name,
      specialty: row.specialty,
      whatsapp: row.whatsapp,
      discount: row.discount || "",
      sortOrder: row.sort_order ?? 0,
    }));
    setPartners(loaded);
    return loaded;
  }

  function editPartner(partner: Partner) {
    setPartnerNotice("");
    setPartnerError("");
    setEditingPartnerId(partner.id);
    setDeletePartnerId(null);
    setPartnerForm({
      name: partner.name,
      specialty: partner.specialty,
      whatsapp: partner.whatsapp,
      discount: partner.discount,
    });
    requestAnimationFrame(() => {
      document.getElementById("formulario-parceria")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function savePartner(event: FormEvent) {
    event.preventDefault();
    if (partnerBusy || role !== "coach") return;
    const validationError = validatePartnerForm(partnerForm);
    if (validationError) {
      setPartnerError(validationError);
      return;
    }
    setPartnerBusy(true);
    setPartnerError("");
    setPartnerNotice("");
    try {
      const clean = {
        name: partnerForm.name.trim(),
        specialty: partnerForm.specialty.trim(),
        whatsapp: normalizeWhatsapp(partnerForm.whatsapp).replace(/^55/, ""),
        discount: partnerForm.discount.trim(),
      };
      if (!configured) {
        if (editingPartnerId) {
          setPartners((current) => current.map((item) => item.id === editingPartnerId ? { ...item, ...clean } : item));
        } else {
          setPartners((current) => [...current, { id: `parceria-${Date.now()}`, sortOrder: current.length + 1, ...clean }]);
        }
      } else {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        if (!myProfileId) throw new Error("Não identifiquei seu perfil de treinador. Saia e entre de novo.");
        const payload = {
          coach_id: myProfileId,
          name: clean.name,
          specialty: clean.specialty,
          whatsapp: clean.whatsapp,
          discount: clean.discount,
          sort_order: editingPartnerId
            ? partners.find((item) => item.id === editingPartnerId)?.sortOrder ?? partners.length + 1
            : partners.length + 1,
          updated_at: new Date().toISOString(),
        };
        const query = editingPartnerId
          ? supabase.from("partner_consultations").update(payload).eq("id", editingPartnerId).eq("coach_id", myProfileId)
          : supabase.from("partner_consultations").insert(payload);
        const { data, error: saveError } = await query
          .select("id, name, specialty, whatsapp, discount, sort_order")
          .single();
        if (saveError || !data) {
          if (isPartnersTableMissing(saveError)) {
            setPartnersAvailable(false);
            throw new Error("Consultas ainda não ativadas. Execute o SQL yesplay-consultas-parcerias.sql no Supabase.");
          }
          if (isPartnerSaveNoRows(saveError)) {
            throw new Error("Não salvou: essa parceria não foi encontrada no seu cadastro. Recarregue o app e tente de novo — nada foi alterado.");
          }
          throw new Error(`Não consegui salvar a parceria: ${saveError?.message || "erro desconhecido"}`);
        }
        setPartnersAvailable(true);
        const saved: Partner = {
          id: data.id, name: data.name, specialty: data.specialty,
          whatsapp: data.whatsapp, discount: data.discount || "", sortOrder: data.sort_order ?? 0,
        };
        setPartners((current) => mergeSavedPartner(current, saved));
        // Confere relendo do banco: só anuncia sucesso se o nome novo
        // estiver gravado de verdade (aluno lê da mesma tabela).
        const refreshed = await loadPartners();
        const confirmed = refreshed?.find((item) => item.id === saved.id);
        if (refreshed && (!confirmed || confirmed.name !== clean.name)) {
          throw new Error("Não salvou no banco: o nome antigo continua lá. Tente salvar de novo; se repetir, me avise.");
        }
      }
      setPartnerForm(emptyPartnerForm);
      setEditingPartnerId(null);
      setPartnerNotice(`Parceria de ${clean.name} salva. Os alunos já veem na aba Consultas.`);
      setNotice(`Parceria de ${clean.name} salva. Os alunos já veem na aba Consultas.`);
      requestAnimationFrame(() => {
        document.getElementById("titulo-consultas")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (caught) {
      // Formulário fica preenchido para tentar de novo sem redigitar.
      setPartnerError(caught instanceof Error ? caught.message : "Não consegui salvar a parceria.");
    } finally {
      setPartnerBusy(false);
    }
  }

  async function deletePartner(partner: Partner) {
    if (partnerBusy || role !== "coach") return;
    setPartnerBusy(true);
    setPartnerError("");
    setPartnerNotice("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const { data: deleted, error: deleteError } = await supabase.from("partner_consultations").delete().eq("id", partner.id).select("id");
        if (deleteError) {
          if (isPartnersTableMissing(deleteError)) {
            setPartnersAvailable(false);
            throw new Error("Consultas ainda não ativadas. Execute o SQL yesplay-consultas-parcerias.sql no Supabase.");
          }
          throw new Error(`Não consegui remover a parceria: ${deleteError.message}`);
        }
        if (!deleted?.length) {
          throw new Error("Não removeu: essa parceria não foi encontrada no seu cadastro. Recarregue o app e tente de novo.");
        }
      }
      setPartners((current) => current.filter((item) => item.id !== partner.id));
      if (editingPartnerId === partner.id) {
        setEditingPartnerId(null);
        setPartnerForm(emptyPartnerForm);
      }
      setDeletePartnerId(null);
      setPartnerNotice(`Parceria de ${partner.name} removida da aba Consultas.`);
      setNotice(`Parceria de ${partner.name} removida da aba Consultas.`);
    } catch (caught) {
      setPartnerError(caught instanceof Error ? caught.message : "Não consegui remover a parceria.");
    } finally {
      setPartnerBusy(false);
    }
  }

  async function loadRaces() {
    if (!configured) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data, error: loadError } = await supabase
      .from("student_races")
      .select("id, student_id, name, race_date, distance_km, goal_time, location, priority, notes, created_at")
      .order("race_date", { ascending: true })
      .limit(1000);
    if (loadError) {
      // Sem o SQL executado, a área de provas mostra aviso amigável e o
      // resto do app (inclusive o gerador sem prova alvo) segue normal.
      setRacesAvailable(!isRacesTableMissing(loadError));
      if (!isRacesTableMissing(loadError)) {
        setError(`Não consegui carregar as provas: ${loadError.message}`);
      }
      return;
    }
    setRacesAvailable(true);
    setRaces((data || []).map((row) => ({
      id: row.id,
      studentId: row.student_id,
      name: row.name,
      raceDate: row.race_date,
      distanceKm: Number(row.distance_km),
      goalTime: row.goal_time || undefined,
      location: row.location || undefined,
      priority: row.priority === "secundaria" ? "secundaria" : "principal",
      notes: row.notes || undefined,
      createdAt: row.created_at,
    })));
  }

  function editRace(race: StudentRace) {
    setEditingRaceId(race.id);
    setRaceForm(raceFormFromRace(race));
    requestAnimationFrame(() => {
      document.getElementById("formulario-prova")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function saveRace(event: FormEvent, student: Student) {
    event.preventDefault();
    if (raceBusy) return;
    const { race, error: validationError } = validateRaceInput(raceForm);
    if (!race) {
      setError(validationError || "Confira os dados da prova.");
      return;
    }
    setRaceBusy(true);
    setError("");
    try {
      if (!configured) {
        if (editingRaceId) {
          setRaces((current) => current.map((item) => item.id === editingRaceId ? { ...item, ...race } : item));
        } else {
          setRaces((current) => [...current, { id: `prova-${Date.now()}`, studentId: student.id, ...race }]);
        }
      } else {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const payload = {
          student_id: student.id,
          name: race.name,
          race_date: race.raceDate,
          distance_km: race.distanceKm,
          goal_time: race.goalTime || null,
          location: race.location || null,
          priority: race.priority,
          notes: race.notes || null,
          updated_at: new Date().toISOString(),
        };
        const query = editingRaceId
          ? supabase.from("student_races").update(payload).eq("id", editingRaceId)
          : supabase.from("student_races").insert(payload);
        const { data, error: saveError } = await query
          .select("id, student_id, name, race_date, distance_km, goal_time, location, priority, notes, created_at")
          .single();
        if (saveError || !data) {
          if (isRacesTableMissing(saveError)) {
            setRacesAvailable(false);
            throw new Error("Provas ainda não ativadas. O treinador precisa executar o SQL yesplay-provas.sql no Supabase.");
          }
          throw new Error(`Não consegui salvar a prova: ${saveError?.message || "erro desconhecido"}`);
        }
        setRacesAvailable(true);
        const saved: StudentRace = {
          id: data.id, studentId: data.student_id, name: data.name, raceDate: data.race_date,
          distanceKm: Number(data.distance_km), goalTime: data.goal_time || undefined,
          location: data.location || undefined,
          priority: data.priority === "secundaria" ? "secundaria" : "principal",
          notes: data.notes || undefined, createdAt: data.created_at,
        };
        setRaces((current) => [...current.filter((item) => item.id !== saved.id), saved]);
      }
      setRaceForm(emptyRaceForm);
      setEditingRaceId(null);
      setNotice(role === "coach"
        ? `Prova salva para ${student.name}. A Criação de treinos passa a mirar a próxima prova principal dele.`
        : "Prova salva! Seu treinador vê aqui e monta seus treinos mirando essa prova.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui salvar a prova.");
    } finally {
      setRaceBusy(false);
    }
  }

  async function deleteRace(race: StudentRace) {
    if (raceBusy) return;
    setRaceBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const { error: deleteError } = await supabase.from("student_races").delete().eq("id", race.id);
        if (deleteError) {
          if (isRacesTableMissing(deleteError)) {
            setRacesAvailable(false);
            throw new Error("Provas ainda não ativadas. O treinador precisa executar o SQL yesplay-provas.sql no Supabase.");
          }
          throw new Error(`Não consegui apagar a prova: ${deleteError.message}`);
        }
      }
      setRaces((current) => current.filter((item) => item.id !== race.id));
      if (editingRaceId === race.id) {
        setEditingRaceId(null);
        setRaceForm(emptyRaceForm);
      }
      setNotice(`Prova "${race.name}" apagada.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui apagar a prova.");
    } finally {
      setRaceBusy(false);
    }
  }

  // Excluir aluno: abre a confirmação com senha no
  // topo da lista, para não apagar ninguém com um toque acidental.
  function askDeleteStudent(student: Student) {
    setDeleteTarget(student);
    setDeleteConfirmPassword("");
    setError("");
    requestAnimationFrame(() => {
      window.setTimeout(() => {
        document.getElementById("excluir-aluno")?.scrollIntoView({ behavior: "smooth", block: "start" });
        document.getElementById("excluir-aluno-senha")?.focus({ preventScroll: true });
      }, 60);
    });
  }

  async function deleteStudent() {
    const student = deleteTarget;
    if (!student || deleteBusy) return;
    if (!deletePasswordMatches(deleteConfirmPassword)) {
      setError("Senha incorreta. Para excluir o aluno, digite a senha de confirmação.");
      return;
    }
    setDeleteBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const { error: deleteError } = await supabase.rpc("delete_student", { p_student_id: student.id });
        if (deleteError) {
          if (isDeleteStudentFunctionMissing(deleteError)) {
            throw new Error("Exclusão ainda não ativada. Execute uma vez o SQL yesplay-excluir-aluno.sql no editor SQL do Supabase e tente de novo.");
          }
          throw new Error(`Não consegui excluir o aluno: ${deleteError.message}`);
        }
      }
      // Some de tudo na hora, sem recarregar: listas, ranking, pagamentos,
      // conversas, provas, treinos e alertas.
      const remaining = students.filter((item) => item.id !== student.id);
      setStudents(remaining);
      setWorkouts((current) => withoutStudent(current, student.id));
      setMessages((current) => withoutStudent(current, student.id));
      setRaces((current) => withoutStudent(current, student.id));
      setAlerts((current) => withoutStudentAlerts(current, student.id, student.name));
      setInviteLinks((current) => {
        const next = { ...current };
        delete next[student.email];
        return next;
      });
      if (selectedStudentId === student.id) setSelectedStudentId(remaining[0]?.id || "");
      if (currentStudentId === student.id) setCurrentStudentId(remaining[0]?.id || "");
      if (openConversationId === student.id) setOpenConversationId("");
      if (editingId === student.id) setEditingId(null);
      if (selectedStudentId === student.id) { setDraft(null); setPdfImport(null); }
      setDeleteTarget(null);
      setDeleteConfirmPassword("");
      setNotice(`Aluno ${student.name} excluído, com treinos, feedback, mensagens, provas, pagamentos, convites e alertas.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui excluir o aluno.");
    } finally {
      setDeleteBusy(false);
    }
  }

  // Apagar uma mensagem de feedback/alerta individual, sem excluir o aluno.
  async function deleteAlert(alert: CoachAlert) {
    if (deleteBusy) return;
    const target = alertDeletionTarget(alert.id);
    const question = target.type === "feedback"
      ? `Apagar o feedback de ${alert.studentName} neste treino? O treino volta a ficar sem feedback registrado.`
      : `Apagar este alerta de ${alert.studentName}? Apaga só o aviso; o aluno e os treinos continuam.`;
    if (!window.confirm(question)) return;
    setDeleteBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const query = target.type === "feedback"
          ? supabase.from("workout_feedback").delete().eq("workout_id", target.workoutId)
          : supabase.from("coach_notifications").delete().eq("id", target.notificationId);
        const { data, error: deleteError } = await query.select("id");
        if (deleteError) {
          throw new Error(`Não consegui apagar: ${deleteError.message}`);
        }
        if (!data?.length && target.type === "feedback") {
          throw new Error("Não consegui apagar o feedback. Execute uma vez o SQL yesplay-excluir-aluno.sql no editor SQL do Supabase e tente de novo.");
        }
      }
      setAlerts((current) => current.filter((item) => item.id !== alert.id));
      if (target.type === "feedback") {
        setWorkouts((current) => current.map((workout) => workout.id === target.workoutId
          ? { ...workout, status: "pendente" as WorkoutStatus, feedback: undefined, effort: undefined, pain: undefined, actualKm: undefined, actualPace: undefined, actualPaceSeconds: undefined, feedbackAt: undefined }
          : workout));
      }
      setNotice(target.type === "feedback" ? "Feedback apagado." : "Alerta apagado.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui apagar.");
    } finally {
      setDeleteBusy(false);
    }
  }

  // Excluir todos os treinos de um aluno mantendo o cadastro: abre a
  // confirmação com a senha, igual ao Excluir aluno, em Treinos do aluno.
  function askDeleteStudentWorkouts() {
    setDeleteWorkoutsOpen(true);
    setDeleteWorkoutsConfirmPassword("");
    setError("");
    requestAnimationFrame(() => {
      window.setTimeout(() => {
        document.getElementById("excluir-treinos-aluno")?.scrollIntoView({ behavior: "smooth", block: "start" });
        document.getElementById("excluir-treinos-aluno-senha")?.focus({ preventScroll: true });
      }, 60);
    });
  }

  async function deleteStudentWorkouts() {
    const student = selectedStudent;
    if (!student || deleteWorkoutsBusy) return;
    if (!deletePasswordMatches(deleteWorkoutsConfirmPassword)) {
      setError("Para excluir os treinos, digite a senha de confirmação.");
      return;
    }
    setDeleteWorkoutsBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const { error: deleteError } = await supabase.rpc("delete_student_workouts", { p_student_id: student.id });
        if (deleteError) {
          if (isDeleteStudentWorkoutsFunctionMissing(deleteError)) {
            throw new Error("Excluir treinos ainda não ativado. Execute uma vez o SQL yesplay-excluir-treinos-aluno.sql no editor SQL do Supabase e tente de novo. Nada foi apagado.");
          }
          throw new Error(`Não consegui excluir os treinos: ${deleteError.message}`);
        }
      }
      // Some da tela na hora: treinos, feedback/evolução/ranking e os
      // alertas nascidos do feedback. Cadastro, zonas, ficha, mensagens,
      // provas, pagamentos e conta continuam.
      const workoutIds = workouts.filter((workout) => workout.studentId === student.id).map((workout) => workout.id);
      setWorkouts((current) => withoutStudent(current, student.id));
      setAlerts((current) => withoutStudentWorkoutAlerts(current, student.id, student.name, workoutIds));
      setStudents((current) => current.map((item) => item.id === student.id
        ? { ...item, planned: 0, completed: 0, adapted: 0, streak: 0, weeklyKm: [], paceHistory: [] }
        : item));
      if (draft?.studentId === student.id) setDraft(null);
      setEditingWorkoutId(null);
      setWorkoutFilter("todos");
      setDeleteWorkoutsOpen(false);
      setDeleteWorkoutsConfirmPassword("");
      setNotice(`Treinos de ${student.name} excluídos (${workoutIds.length} treino${workoutIds.length === 1 ? "" : "s"}). O cadastro continua: crie os novos em Criação de treinos.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui excluir os treinos.");
    } finally {
      setDeleteWorkoutsBusy(false);
    }
  }

  // Excluir só a planilha ativa: confirmação com contagem e intervalo,
  // sem apagar histórico. Serve em Treinos do aluno e na Criação de
  // treinos, que é onde ele vai pôr a planilha nova.
  function askDeleteActivePlan() {
    setDeleteActivePlanOpen(true);
    setDeleteActivePlanDone(null);
    setError("");
    requestAnimationFrame(() => {
      window.setTimeout(() => {
        document.getElementById("excluir-planilha-ativa")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    });
  }

  async function deleteActivePlan() {
    const student = selectedStudent;
    if (!student || deleteActivePlanBusy || !selectedActivePlan.count) return;
    const summary = selectedActivePlan;
    setDeleteActivePlanBusy(true);
    setError("");
    try {
      let removed = summary.count;
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const { data, error: deleteError } = await supabase.rpc("delete_student_active_plan", { p_student_id: student.id });
        if (deleteError) {
          if (isDeleteActivePlanFunctionMissing(deleteError)) {
            throw new Error("Excluir só a planilha ativa ainda não ativado. Execute uma vez o SQL yesplay-excluir-planilha-ativa.sql no editor SQL do Supabase e tente de novo. Nada foi apagado.");
          }
          throw new Error(`Não consegui excluir a planilha ativa: ${deleteError.message}. Nada foi apagado.`);
        }
        if (typeof data === "number") removed = data;
      }
      // Some da tela só a parte ativa; feitos, feedback, evolução e
      // ranking continuam, porque nenhum treino registrado sai.
      setWorkouts((current) => withoutActivePlan(current, student.id, todayISO));
      setEditingWorkoutId(null);
      setDeleteActivePlanOpen(false);
      setDeleteActivePlanDone({ studentId: student.id, count: removed });
      setNotice(
        `Planilha ativa de ${student.name} excluída (${removed} treino${removed === 1 ? "" : "s"} de hoje em diante sem feedback). ` +
        `Feitos, feedback, evolução e ranking ficaram. Agora ponha a planilha nova em Criação de treinos.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui excluir a planilha ativa. Nada foi apagado.");
    } finally {
      setDeleteActivePlanBusy(false);
    }
  }

  // Excluir um treino só: confirmação mostrando o treino e, se já
  // tiver registro, avisando que ele sai junto da evolução/ranking.
  // Treino de hoje em diante avisa o aluno em Mensagens (mesmo padrão
  // do treino atualizado); passado não avisa.
  async function deleteSingleWorkout(workout: Workout) {
    const student = selectedStudent;
    if (!student || deleteWorkoutBusy) return;
    setDeleteWorkoutBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
        const { error: deleteError } = await supabase.rpc("delete_student_workout", { p_workout_id: workout.id });
        if (deleteError) {
          if (isDeleteSingleWorkoutFunctionMissing(deleteError)) {
            throw new Error("Excluir um treino ainda não ativado. Execute uma vez o SQL yesplay-excluir-um-treino.sql no editor SQL do Supabase e tente de novo. Nada foi apagado.");
          }
          throw new Error(`Não consegui excluir o treino: ${deleteError.message}. Nada foi apagado.`);
        }
      }
      const noticeMessage = workoutDeletionNoticeMessage(workout, todayISO);
      let studentNotified = false;
      let notifyFailed = false;
      if (noticeMessage) {
        if (!configured) {
          setMessages((current) => [...current, {
            id: `msg-${Date.now()}`, studentId: workout.studentId, senderRole: "coach" as const,
            body: noticeMessage, createdAt: new Date().toISOString(), readAt: null,
          }]);
          studentNotified = true;
        } else {
          try {
            const supabase = getSupabaseBrowserClient();
            if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
            let profileId = myProfileId;
            if (!profileId) {
              const { data: auth } = await supabase.auth.getUser();
              profileId = auth.user?.id || "";
            }
            if (!profileId) throw new Error("Não consegui identificar seu login.");
            const { data, error: insertError } = await supabase.from("messages").insert({
              student_id: workout.studentId,
              coach_id: profileId,
              sender_role: "coach",
              sender_profile_id: profileId,
              body: noticeMessage,
            }).select("id, student_id, sender_role, body, created_at, read_at").single();
            if (insertError || !data) {
              if (isMessagesTableMissing(insertError)) setMessagesAvailable(false);
              throw new Error(insertError?.message || "erro desconhecido ao avisar o aluno");
            }
            setMessagesAvailable(true);
            setMessages((current) => [...current.filter((message) => message.id !== data.id), {
              id: data.id, studentId: data.student_id, senderRole: data.sender_role,
              body: data.body, createdAt: data.created_at, readAt: data.read_at,
            }]);
            void notifyPush("treino-atualizado", data.id);
            studentNotified = true;
          } catch {
            notifyFailed = true;
          }
        }
      }
      setWorkouts((current) => withoutWorkout(current, workout.id));
      setAlerts((current) => current.filter((alert) => alert.id !== `feedback-${workout.id}`));
      if (editingWorkoutId === workout.id) setEditingWorkoutId(null);
      setDeleteWorkoutTargetId(null);
      setNotice(
        `Treino excluído: ${workout.title} (${formatWorkoutDate(workout.scheduledOn)}) de ${student.name}. O resto da planilha continua.` +
        (studentNotified
          ? " Avisei o aluno em Mensagens: aparece como não lida para ele no app."
          : notifyFailed
            ? " Não deu para avisar o aluno em Mensagens — vale mandar um recado para ele conferir Minha semana."
            : ""),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui excluir o treino. Nada foi apagado.");
    } finally {
      setDeleteWorkoutBusy(false);
    }
  }

  // Atualiza mensagens a cada 30 segundos com o app aberto. Com o app
  // fechado, quem avisa é o push na tela do celular (botão 🔔).
  useEffect(() => {
    if (!configured || !role || role === "visitor") return;
    // Mesmo se a tabela ainda não existia na última tentativa, continua
    // tentando: depois que o SQL é executado, ativa sozinho sem recarregar.
    const timer = window.setInterval(() => { void loadMessages(); }, 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role]);

  // Abrir a conversa marca as mensagens recebidas como lidas.
  useEffect(() => {
    if (view !== "mensagens") return;
    if (configured) void loadMessages();
    if (role === "coach" && openConversationId && countUnread(messages, "student", openConversationId)) {
      void markMessagesRead(openConversationId, "student");
    }
    if ((role === "student" || role === "blocked" || role === "paused") && currentStudentId && countUnread(messages, "coach", currentStudentId)) {
      void markMessagesRead(currentStudentId, "coach");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, role, openConversationId, currentStudentId, messages.length]);

  useEffect(() => {
    if (configured && role === "coach" && view === "painel") {
      void loadVisitorInvites();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role, view]);

  // Recarrega as provas ao abrir Minhas provas ou o gerador: se o SQL foi
  // executado depois do login, ativa sem precisar sair e entrar de novo.
  useEffect(() => {
    if (configured && role && role !== "visitor" && (view === "provas" || view === "gerador" || view === "alunos")) {
      void loadRaces();
    }
    if (configured && (role === "coach" || role === "student") && view === "consultas") {
      void loadPartners();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, role, view]);

  function clearPendingInvite() {
    setPendingInviteCode("");
    try { window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY); } catch { /* nada a limpar */ }
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("convite");
      url.hash = "";
      window.history.replaceState(null, "", url.toString());
    } catch { /* URL continua como está */ }
  }

  function keepPendingInvite(code: string) {
    const clean = code.trim();
    if (!clean) return;
    setInviteCode(clean);
    setPendingInviteCode(clean);
    try { window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, clean); } catch { /* segue só no estado */ }
  }

  // Código do convite relido na hora do login (estado, URL ou aparelho):
  // o vínculo do aluno que voltou não pode depender só do estado da tela.
  function freshPendingInviteCode(): string {
    let storedCode = "";
    try { storedCode = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY) || ""; } catch { /* segue sem armazenamento */ }
    return resolvePendingInviteCode({
      stateCode: pendingInviteCode || inviteCode,
      urlSearch: window.location.search,
      storedCode,
    });
  }

  // Quem já tinha conta (aluno excluído que voltou) entra com a senha
  // antiga; o convite válido vincula ao novo cadastro aqui, com a trava
  // no banco. Mesmo sem o código guardado na tela, o banco procura um
  // convite válido para o e-mail autenticado — sem isso o aluno caía na
  // mensagem de conta excluída com o convite esperando. Antes do SQL de
  // correção, cai para a função antiga com o código; sem código, avisa
  // em português com o próximo passo, sem gastar convite nenhum.
  async function linkPendingInviteAfterLogin(
    supabase: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>,
    userId: string,
    profileRole: string | null,
  ): Promise<{ linked: boolean; accessStatus?: string }> {
    const code = freshPendingInviteCode();
    const attempt = returningLinkAttempt({ pendingInviteCode: code, profileRole });
    if (attempt === "ignorar-treinador-ou-visitante") {
      if (code) {
        clearPendingInvite();
        setNotice("Você entrou com um acesso que não é de aluno, então o convite não foi vinculado.");
      }
      return { linked: false };
    }
    let { data: linkData, error: linkError } = await supabase.rpc("accept_returning_student_invite_v2", {
      invite_code: code || null,
    });
    if (linkError && isReturningStudentV2Missing(linkError)) {
      if (!code) {
        if (profileRole) return { linked: false };
        await supabase.auth.signOut();
        throw new Error(RETURNING_STUDENT_NOT_ACTIVATED);
      }
      const legacy = await supabase.rpc("accept_returning_student_invite", { invite_code: code });
      linkData = legacy.data ? { access_status: undefined } : null;
      linkError = legacy.error;
    }
    if (!linkError) {
      clearPendingInvite();
      setExistingAccount(false);
      setNotice("Conta vinculada ao seu cadastro de aluno. Bem-vindo de volta!");
      const accessStatus = (linkData as { access_status?: string } | null)?.access_status;
      return { linked: true, accessStatus };
    }
    if (isReturningStudentFunctionMissing(linkError)) {
      if (profileRole) {
        setNotice(RETURNING_STUDENT_NOT_ACTIVATED);
        return { linked: false };
      }
      await supabase.auth.signOut();
      throw new Error(RETURNING_STUDENT_NOT_ACTIVATED);
    }
    if (isNoReturningInviteError(linkError)) {
      // Login normal de aluno já vinculado: nenhum convite esperando é
      // o esperado, entra sem aviso. Sem perfil, explica a saída.
      if (profileRole) return { linked: false };
      await supabase.auth.signOut();
      throw new Error(UNLINKED_LOGIN_MESSAGE);
    }
    const message = translateAuthError(linkError, "Não foi possível vincular este convite. Peça um novo convite ao treinador.");
    if (profileRole) {
      if (code) {
        clearPendingInvite();
        setNotice(`Convite não vinculado: ${message}`);
      }
      return { linked: false };
    }
    await supabase.auth.signOut();
    throw new Error(message);
  }

  async function requestPasswordRecovery() {
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) throw new Error("Digite seu e-mail primeiro, depois toque em “Esqueci minha senha”.");
      keepPendingInvite(pendingInviteCode || inviteCode);
      const redirectTo = pendingInviteCode || inviteCode
        ? `${window.location.origin}/?convite=${encodeURIComponent((pendingInviteCode || inviteCode).trim())}`
        : window.location.origin;
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
      if (recoveryError) throw recoveryError;
      setNotice("Se este e-mail tiver conta no app, enviamos um link para criar uma nova senha. Abra o link, crie a senha e depois entre normalmente; se você abriu pelo convite, ele continua guardado neste aparelho.");
    } catch (caught) {
      setError(translateAuthError(caught as { message?: string }, "Não foi possível enviar o link de recuperação. Confira o e-mail e tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  async function saveRecoveredPassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
      if (newPassword.length < 8) throw new Error("A nova senha precisa ter pelo menos 8 caracteres.");
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session?.user) {
        throw new Error("Este link de recuperação expirou. Toque em “Esqueci minha senha” para receber outro.");
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw updateError;
      setRecoveryMode(false);
      setNewPassword("");
      setPassword("");
      setAuthMode("login");
      setNotice("Senha nova salva. Entrando no app...");
      await finishLogin(supabase, sessionData.session.user.id);
    } catch (caught) {
      setError(translateAuthError(caught as { message?: string }, "Não foi possível salvar a nova senha. Peça um novo link em “Esqueci minha senha”."));
    } finally {
      setBusy(false);
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (authError || !data.user) throw authError || new Error("Não foi possível entrar.");
      await finishLogin(supabase, data.user.id);
    } catch (caught) {
      setError(translateAuthError(caught as { message?: string }, "Erro ao entrar. Confira e-mail e senha e tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  async function finishLogin(
    supabase: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>,
    userId: string,
  ) {
      const data = { user: { id: userId } };
      let { data: profile } = await supabase
        .from("profiles")
        .select("role, access_status")
        .eq("id", data.user.id)
        .maybeSingle();
      const linkedReturning = await linkPendingInviteAfterLogin(supabase, data.user.id, profile?.role ?? null);
      if (linkedReturning.linked) {
        const refreshed = await supabase
          .from("profiles")
          .select("role, access_status")
          .eq("id", data.user.id)
          .maybeSingle();
        profile = refreshed.data
          || { role: "student", access_status: linkedReturning.accessStatus || "active" };
      }
      if (!profile) {
        throw new Error(UNLINKED_LOGIN_MESSAGE);
      }
      setMyProfileId(data.user.id);
      const { data: authUser } = await supabase.auth.getUser();
      setProvisionalPassword(mustChangePassword(authUser.user?.user_metadata));
      // Professor visitante: não carrega alunos, mensagens nem provas
      // reais. A área dele é só a demonstração fictícia; bloqueado cai
      // na tela de acesso bloqueado, sem dado nenhum.
      const visitorDecision = visitorLoginDecision(profile.role, profile.access_status);
      if (visitorDecision) {
        setStudents([]); setWorkouts([]); setAlerts([]);
        setMessages([]); setRaces([]);
        setSelectedStudentId(""); setCurrentStudentId("");
        setVisitorBlocked(visitorDecision === "revoked");
        setRole("visitor");
        setView("painel");
        setNotice(visitorDecision === "revoked"
          ? ""
          : "Você entrou como professor visitante: só visualização, com alunos fictícios de demonstração.");
        return;
      }
      void loadMessages();
      void loadRaces();
      // Acesso marcado como bloqueado no banco só continua bloqueado se for
      // bloqueio manual do treinador ou mensalidade vencida há 15+ dias com
      // a cobrança já ativa. Antes do início da cobrança (padrão: janeiro
      // de 2027), ninguém fica bloqueado por mensalidade.
      let stillBlocked = profile.access_status === "blocked";
      let loginPaused = false;
      // Confere também quem ainda não foi marcado bloqueado no banco: se a
      // mensalidade venceu há 15+ dias e não foi paga, bloqueia no login
      // mesmo que o cron diário não tenha rodado.
      if (profile.role !== "coach") {
        const { settings: billing } = await loadBillingSettings(supabase);
        setBillingSettings(billing);
        setBillingForm({ billingStartDate: billing.billingStartDate, dueDay: String(billing.dueDay) });
        const { data: studentRow } = await supabase
          .from("students").select("*").eq("profile_id", data.user.id).maybeSingle();
        loginPaused = Boolean(studentRow?.paused_at);
        if (studentRow?.manual_block) {
          stillBlocked = true;
        } else if (studentRow?.id || stillBlocked) {
          const cycle = studentBillingCycleState(billing, studentRow?.billing_due_day, todayInSaoPaulo(), false);
          if (!cycle.active || isBillingExemptForMonth(
            { pausedAt: studentRow?.paused_at, billingResumeMonth: studentRow?.billing_resume_month },
            cycle.referenceMonth,
          )) {
            // Pausado (ou mês da volta) nunca bloqueia por mensalidade.
            stillBlocked = false;
          } else if (studentRow?.id) {
            const { data: paymentRow } = await supabase
              .from("payments").select("status")
              .eq("student_id", studentRow.id)
              .eq("reference_month", cycle.referenceMonth)
              .maybeSingle();
            stillBlocked = paymentRow?.status !== "paid" && todayInSaoPaulo() >= cycle.blockDate;
          } else {
            stillBlocked = todayInSaoPaulo() >= cycle.blockDate;
          }
        }
      }
      if (stillBlocked) {
        setRole("blocked");
        setView("pagamento");
        await loadStudentsFromSupabase(data.user.id);
        void notifyPush("novo-aluno");
      } else if (loginPaused && profile.role !== "coach") {
        // Pausado: aviso de pausa, Mensagens aberta, histórico em
        // Evolução e sem treino novo nem mensalidade.
        setRole("paused");
        setView("mensagens");
        setNotice(PAUSED_STUDENT_NOTICE);
        await loadStudentsFromSupabase(data.user.id);
        void notifyPush("novo-aluno");
      } else if (profile.role === "coach") {
        setRole("coach");
        setView("painel");
        await loadStudentsFromSupabase();
      } else {
        setRole("student");
        setView("semana");
        await loadStudentsFromSupabase(data.user.id);
        void notifyPush("novo-aluno");
      }
  }

  async function signup(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
      if (!inviteCode.trim()) throw new Error("Cadastro somente por convite do treinador. Abra o link de convite que ele enviou.");
      const cleanEmail = email.trim().toLowerCase();
      if (authMode === "visitor-invite") {
        const { data: visitorStatus, error: visitorError } = await supabase.rpc("validate_visitor_invite", {
          invite_code: inviteCode.trim(),
          invite_email: cleanEmail,
        });
        if (visitorError) {
          throw new Error(isVisitorAccessMissing(visitorError)
            ? "O acesso de professor visitante ainda não foi ativado pelo treinador. Peça para ele ativar e gerar um novo convite."
            : "Não foi possível validar o convite. Confira o e-mail e tente de novo; se continuar, peça um novo convite ao treinador.");
        }
        if (visitorStatus !== "ok") {
          const visitorMessages: Record<string, string> = {
            email_diferente: "Este convite foi emitido para outro e-mail. Crie a conta com o mesmo e-mail que o treinador cadastrou.",
            expirado: "Este convite expirou. Peça um novo convite ao treinador.",
            usado: "Este convite já foi utilizado. Se você já criou a conta, use Entrar com seu e-mail e senha.",
            revogado: "Este convite foi revogado pelo treinador.",
            invalido: "Código de convite inválido. Abra o link que o treinador enviou, sem digitar o código na mão.",
          };
          throw new Error(visitorMessages[visitorStatus as string] || "Convite inválido. Peça um novo convite ao treinador.");
        }
        const { data: visitorData, error: visitorSignupError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: signupName,
              phone: signupPhone,
              role: "visitor",
              visitor_invite_code: inviteCode.trim(),
            },
          },
        });
        if (visitorSignupError) {
          if (isAlreadyRegisteredError(visitorSignupError)) {
            setExistingAccount(true);
            setPassword("");
            setAuthMode("login");
            setNotice(EXISTING_ACCOUNT_NOTICE);
            return;
          }
          throw new Error(translateAuthError(visitorSignupError, "Não foi possível criar a conta com este convite. Confira se o e-mail é o mesmo do convite; se estiver certo, peça um novo convite ao treinador."));
        }
        if (!visitorData.session) {
          setNotice("Cadastro criado. Confirme o e-mail, se o Supabase pedir, e depois entre com sua senha.");
          setAuthMode("login");
          return;
        }
        setNotice("Conta de professor visitante criada. Você vê só a demonstração do app, sem alunos reais.");
        await login(new Event("submit") as unknown as FormEvent);
        return;
      }
      const { data: inviteStatus } = await supabase.rpc("validate_student_invite", {
        invite_code: inviteCode.trim(),
        invite_email: cleanEmail,
      });
      if (inviteStatus && inviteStatus !== "ok") {
        const messages: Record<string, string> = {
          email_diferente: "Este convite foi emitido para outro e-mail. Crie a conta com o mesmo e-mail que o treinador cadastrou, ou peça para ele corrigir seu e-mail e gerar um novo convite.",
          expirado: "Este convite expirou. Peça um novo convite ao treinador.",
          usado: "Este convite já foi utilizado. Se você já criou a conta, use Entrar com seu e-mail e senha.",
          sem_aluno: "Este convite está sem aluno vinculado. Peça um novo convite ao treinador.",
          invalido: "Código de convite inválido. Abra o link que o treinador enviou, sem digitar o código na mão.",
        };
        throw new Error(messages[inviteStatus as string] || "Convite inválido. Peça um novo convite ao treinador.");
      }
      const { data, error: signupError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: signupName,
            phone: signupPhone,
            role: "student",
            invite_code: inviteCode.trim(),
          },
        },
      });
      if (signupError) {
        if (isAlreadyRegisteredError(signupError)) {
          // Aluno excluído que voltou: a conta de login continua
          // existindo. Guarda o convite e guia para entrar com a senha
          // antiga; o vínculo acontece depois do login.
          keepPendingInvite(inviteCode);
          setExistingAccount(true);
          setPassword("");
          setAuthMode("login");
          setNotice(EXISTING_ACCOUNT_NOTICE);
          return;
        }
        throw new Error(translateAuthError(signupError, "Não foi possível criar a conta com este convite. Confira se o e-mail é o mesmo que o treinador cadastrou; se estiver certo, peça um novo convite."));
      }
      if (!data.session) {
        keepPendingInvite(inviteCode);
        setNotice("Cadastro criado. Confirme o e-mail, se o app pedir, e depois entre com sua senha para concluir o vínculo com seu cadastro.");
        setAuthMode("login");
        return;
      }
      if (inviteCode) {
        const { error: inviteError } = await supabase.rpc("accept_student_invite", { invite_code: inviteCode.trim() });
        if (inviteError && !inviteError.message.toLowerCase().includes("já foi utilizado")) {
          throw new Error(`Conta criada, mas o convite não vinculou: ${translateAuthError(inviteError, "peça um novo convite ao treinador.")}`);
        }
      }
      clearPendingInvite();
      setNotice("Conta criada e vinculada ao seu cadastro de aluno.");
      await login(new Event("submit") as unknown as FormEvent);
    } catch (caught) {
      setError(translateAuthError(caught as { message?: string }, "Erro ao criar conta. Confira os dados e tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  async function loadStudentsFromSupabase(profileId?: string) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let query = supabase.from("students").select("*").eq("active", true).order("full_name");
    if (profileId) query = query.eq("profile_id", profileId);
    const { data, error: loadError } = await query;
    if (loadError) {
      setStudents([]); setWorkouts([]); setAlerts([]);
      setError(`Login feito, mas não consegui carregar alunos: ${loadError.message}`);
      return;
    }
    if (!data?.length) {
      setStudents([]); setWorkouts([]); setAlerts([]);
      setSelectedStudentId(""); setCurrentStudentId("");
      setNotice("Login feito. Ainda não há alunos cadastrados no Supabase.");
      return;
    }
    const studentIds = data.map((row) => row.id);
    // Configuração da cobrança (início e dia do vencimento). Sem a tabela
    // no banco, vale o padrão janeiro/2027 + dia 10, sem quebrar o app.
    const { settings: billing, available: billingAvailable } = await loadBillingSettings(supabase);
    setBillingSettings(billing);
    setBillingSettingsAvailable(billingAvailable);
    setBillingForm({ billingStartDate: billing.billingStartDate, dueDay: String(billing.dueDay) });
    const billingNow = billingCycleState(billing, todayInSaoPaulo(), false);
    const referenceMonth = billingNow.referenceMonth;
    // Ciclo de cada aluno (dia próprio pode cair noutro mês de referência).
    const cycleByStudent = new Map(
      data.map((row) => [
        row.id,
        studentBillingCycleState(billing, row.billing_due_day, todayInSaoPaulo(), false),
      ]),
    );
    const referenceMonths = [...new Set([...cycleByStudent.values()].map((cycle) => cycle.referenceMonth))];
    const [{ data: paymentRows }, { data: workoutRows }, { data: feedbackRows }, notificationResult, inviteResult, stravaResult, garminResult, polarResult] = await Promise.all([
      // paid_reported_at ("Já paguei" aguardando conferência) vem do SQL
      // dos avisos; sem ele, busca sem a coluna e o resto segue normal.
      (async () => {
        const withReported = await supabase.from("payments")
          .select("student_id, reference_month, status, paid_reported_at")
          .in("reference_month", referenceMonths).in("student_id", studentIds);
        if (!withReported.error) return withReported;
        return supabase.from("payments").select("student_id, reference_month, status")
          .in("reference_month", referenceMonths).in("student_id", studentIds);
      })(),
      // Paginado: sem range o Supabase corta em 1.000 linhas e, com
      // dezembro + janeiro publicados, planilha inteira sumia da tela
      // (ex.: a de janeiro fora do seletor de origem da cópia).
      // Ordenação estável terminando no id para paginar sem repetir.
      fetchAllPages((from, to) => supabase
        .from("workouts")
        .select("*, training_cycles!inner(status, title, starts_on)")
        .in("student_id", studentIds)
        .eq("training_cycles.status", "published")
        .order("week_number")
        .order("scheduled_on", { ascending: true, nullsFirst: true })
        .order("id")
        .range(from, to)),
      fetchAllPages((from, to) => supabase
        .from("workout_feedback")
        .select("workout_id, student_id, status, actual_km, avg_pace_seconds, effort, pain, comment, created_at, duration_minutes, avg_heart_rate, source")
        .in("student_id", studentIds)
        .order("created_at", { ascending: false })
        .order("workout_id")
        .range(from, to)),
      profileId
        ? Promise.resolve({ data: [] as never[], error: null })
        : supabase
            .from("coach_notifications")
            .select("id, student_id, kind, message, urgent, read_at, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
      profileId
        ? Promise.resolve({ data: [] as never[], error: null })
        : supabase
            .from("student_invites")
            .select("email, code, student_id")
            .is("accepted_at", null)
            .gt("expires_at", new Date().toISOString())
            .order("created_at", { ascending: false }),
      // Resumo do Strava para o treinador verificar (RLS: aluno vê o
      // próprio, treinador o dos alunos dele; visitante não vê nada).
      // Sem a tabela/coluna das parciais (SQL não executado), busca sem
      // as parciais e o resto segue normal.
      (async () => {
        const withSplits = await supabase
          .from("strava_activities")
          .select("workout_id, started_at, local_date, distance_km, moving_time_seconds, avg_pace_seconds, avg_heart_rate, splits")
          .in("student_id", studentIds)
          .not("workout_id", "is", null);
        if (!withSplits.error) return withSplits;
        return supabase
          .from("strava_activities")
          .select("workout_id, started_at, local_date, distance_km, moving_time_seconds, avg_pace_seconds, avg_heart_rate")
          .in("student_id", studentIds)
          .not("workout_id", "is", null);
      })(),
      // Resumo do Garmin para o treinador verificar (mesma regra de
      // leitura do Strava). Sem a tabela (SQL não executado), o resto
      // segue normal e o cartão mostra o que falta ativar.
      supabase
        .from("garmin_activities")
        .select("workout_id, started_at, local_date, distance_km, duration_seconds, avg_pace_seconds, avg_heart_rate, splits")
        .in("student_id", studentIds)
        .not("workout_id", "is", null),
      // Resumo do Polar (mesma regra de leitura). Sem a tabela (SQL
      // não executado), o resto segue normal.
      supabase
        .from("polar_activities")
        .select("workout_id, started_at, local_date, distance_km, duration_seconds, avg_pace_seconds, avg_heart_rate, splits")
        .in("student_id", studentIds)
        .not("workout_id", "is", null),
    ]);
    const paymentByStudent = new Map(
      ((paymentRows || []) as { student_id: string; reference_month: string; status: string }[])
        .filter((row) => cycleByStudent.get(row.student_id)?.referenceMonth === row.reference_month)
        .map((row) => [row.student_id, row.status]),
    );
    setPaidReportedByStudent(Object.fromEntries(
      ((paymentRows || []) as { student_id: string; reference_month: string; status: string; paid_reported_at?: string | null }[])
        .filter(
          (row) =>
            row.paid_reported_at &&
            row.status !== "paid" &&
            cycleByStudent.get(row.student_id)?.referenceMonth === row.reference_month,
        )
        .map((row) => [row.student_id, row.paid_reported_at as string]),
    ));
    const statusMap: Record<string, WorkoutStatus> = {
      pending: "pendente", done: "feito", adapted: "adaptado", missed: "nao-feito",
    };
    const feedbackByWorkout = new Map((feedbackRows || []).map((row) => [row.workout_id, row]));
    const stravaByWorkout = new Map(
      (stravaResult.error ? [] : stravaResult.data || []).map((row) => [row.workout_id, row]),
    );
    const garminByWorkout = new Map(
      (garminResult.error ? [] : garminResult.data || []).map((row) => [row.workout_id, row]),
    );
    const polarByWorkout = new Map(
      (polarResult.error ? [] : polarResult.data || []).map((row) => [row.workout_id, row]),
    );
    const loadedWorkouts: Workout[] = (workoutRows || []).map((row) => {
      const fb = feedbackByWorkout.get(row.id);
      const paceSeconds = fb?.avg_pace_seconds ? Number(fb.avg_pace_seconds) : 0;
      return {
        id: row.id,
        studentId: row.student_id,
        week: row.week_number,
        weekday: row.weekday,
        title: row.title,
        type: row.workout_type,
        description: row.description,
        // Total soma todos os blocos da descrição: treino já publicado
        // com planned_km só da parte principal mostra o total certo.
        distanceKm: workoutTotalKm({ description: row.description, distanceKm: Number(row.planned_km || 0) }),
        status: (fb && statusMap[fb.status]) || statusMap[row.status] || "pendente",
        feedback: fb?.comment || undefined,
        effort: fb?.effort ?? undefined,
        pain: fb?.pain || undefined,
        actualKm: fb?.actual_km != null ? Number(fb.actual_km) : undefined,
        actualPace: paceSeconds ? `${Math.floor(paceSeconds / 60)}'${String(paceSeconds % 60).padStart(2, "0")}/km` : undefined,
        actualPaceSeconds: paceSeconds || undefined,
        scheduledOn: row.scheduled_on || undefined,
        feedbackAt: fb?.created_at || undefined,
        strava: (() => {
          const activity = stravaByWorkout.get(row.id);
          if (activity) {
            return {
              distanceKm: Number(activity.distance_km || 0),
              movingTimeSeconds: Number(activity.moving_time_seconds || 0) || undefined,
              avgPaceSeconds: activity.avg_pace_seconds ? Number(activity.avg_pace_seconds) : undefined,
              avgHeartRate: activity.avg_heart_rate ? Number(activity.avg_heart_rate) : undefined,
              startedAt: activity.started_at || undefined,
              localDate: activity.local_date || undefined,
              splits: parseStoredStravaSplits(
                (activity as { splits?: unknown }).splits,
              ),
            };
          }
          // Reserva: feedback nascido do Strava sem linha de atividade.
          if (fb?.source === "strava" && fb.actual_km != null) {
            return {
              distanceKm: Number(fb.actual_km),
              movingTimeSeconds: fb.duration_minutes ? Math.round(Number(fb.duration_minutes) * 60) : undefined,
              avgPaceSeconds: paceSeconds || undefined,
              avgHeartRate: fb.avg_heart_rate ? Number(fb.avg_heart_rate) : undefined,
              localDate: row.scheduled_on || undefined,
            };
          }
          return undefined;
        })(),
        garmin: (() => {
          const activity = garminByWorkout.get(row.id);
          if (activity) {
            return {
              distanceKm: Number(activity.distance_km || 0),
              movingTimeSeconds: Number(activity.duration_seconds || 0) || undefined,
              avgPaceSeconds: activity.avg_pace_seconds ? Number(activity.avg_pace_seconds) : undefined,
              avgHeartRate: activity.avg_heart_rate ? Number(activity.avg_heart_rate) : undefined,
              startedAt: activity.started_at || undefined,
              localDate: activity.local_date || undefined,
              splits: parseStoredStravaSplits(
                (activity as { splits?: unknown }).splits,
              ),
            };
          }
          if (fb?.source === "garmin" && fb.actual_km != null) {
            return {
              distanceKm: Number(fb.actual_km),
              movingTimeSeconds: fb.duration_minutes ? Math.round(Number(fb.duration_minutes) * 60) : undefined,
              avgPaceSeconds: paceSeconds || undefined,
              avgHeartRate: fb.avg_heart_rate ? Number(fb.avg_heart_rate) : undefined,
              localDate: row.scheduled_on || undefined,
            };
          }
          return undefined;
        })(),
        polar: (() => {
          const activity = polarByWorkout.get(row.id);
          if (activity) {
            return {
              distanceKm: Number(activity.distance_km || 0),
              movingTimeSeconds: Number(activity.duration_seconds || 0) || undefined,
              avgPaceSeconds: activity.avg_pace_seconds ? Number(activity.avg_pace_seconds) : undefined,
              avgHeartRate: activity.avg_heart_rate ? Number(activity.avg_heart_rate) : undefined,
              startedAt: activity.started_at || undefined,
              localDate: activity.local_date || undefined,
              splits: parseStoredStravaSplits(
                (activity as { splits?: unknown }).splits,
              ),
            };
          }
          if (fb?.source === "polar" && fb.actual_km != null) {
            return {
              distanceKm: Number(fb.actual_km),
              movingTimeSeconds: fb.duration_minutes ? Math.round(Number(fb.duration_minutes) * 60) : undefined,
              avgPaceSeconds: paceSeconds || undefined,
              avgHeartRate: fb.avg_heart_rate ? Number(fb.avg_heart_rate) : undefined,
              localDate: row.scheduled_on || undefined,
            };
          }
          return undefined;
        })(),
        cycleId: row.cycle_id || undefined,
        cycleTitle: row.training_cycles?.title || undefined,
        cycleStartsOn: row.training_cycles?.starts_on || undefined,
      };
    });
    const mapped: Student[] = data.map((row) => {
      const own = loadedWorkouts.filter((workout) => workout.studentId === row.id);
      const paymentStatus = paymentByStudent.get(row.id);
      return {
        id: row.id,
        name: row.full_name,
        email: row.email,
        phone: row.phone,
        cpf: row.cpf || undefined,
        profileId: row.profile_id || undefined,
        coachId: row.coach_id || undefined,
        monthlyFee: Number(row.monthly_fee) > 0 ? Number(row.monthly_fee) : MONTHLY_FEE,
        manualBlock: Boolean(row.manual_block),
        pausedAt: row.paused_at || undefined,
        birthDate: row.birth_date || undefined,
        billingResumeMonth: row.billing_resume_month || undefined,
        billingDueDay: normalizeStudentDueDay(row.billing_due_day),
        injuryHistory: row.injury_history || undefined,
        healthConditions: row.health_conditions || undefined,
        weightKg: row.weight_kg != null ? Number(row.weight_kg) : undefined,
        heightCm: row.height_cm != null ? Number(row.height_cm) : undefined,
        bodyFatPercent: row.body_fat_percent != null ? Number(row.body_fat_percent) : undefined,
        asaasCustomerId: row.asaas_customer_id || undefined,
        frequency: row.frequency,
        goal: row.goal || "",
        level: row.level || "intermediário",
        // Antes do início da cobrança, mensalidade não atrasa nem bloqueia;
        // só o bloqueio manual do treinador vale.
        // Sem linha de pagamento do mês, o estado vem da data: passou do
        // vencimento é atrasado e 15 dias depois é bloqueado, mesmo se o
        // cron não rodou. Linha paga continua mandando.
        paymentStatus: row.manual_block
          ? "bloqueado"
          : row.paused_at
            ? "pausado"
            : !billingNow.active ||
                isBillingExemptForMonth(
                  { pausedAt: row.paused_at, billingResumeMonth: row.billing_resume_month },
                  cycleByStudent.get(row.id)?.referenceMonth || referenceMonth,
                )
              ? "pendente"
              : paymentStatus === "paid"
                ? "pago"
                : cycleByStudent.get(row.id)?.status || billingNow.status,
        paymentPaid: !row.paused_at && paymentStatus === "paid",
        zones: row.zones?.Z1 ? row.zones : {
          Z1: { pace: "—", use: "Aquecimento e recuperação" }, Z2: { pace: "—", use: "Base aeróbica" },
          Z3: { pace: "—", use: "Moderado" }, Z4: { pace: "—", use: "Limiar" }, Z5: { pace: "—", use: "Velocidade" },
        },
        targets: Array.isArray(row.targets) ? row.targets : [],
        planned: own.length,
        completed: own.filter((workout) => workout.status === "feito").length,
        // Ranking é do mês corrente e zera todo mês, para aluno novo não
        // nascer atrás de quem já acumulou feitos nos meses anteriores.
        completedThisMonth: completedInMonth(own, todayInSaoPaulo().slice(0, 7)),
        adapted: own.filter((workout) => workout.status === "adaptado").length,
        streak: (() => {
          let streak = 0;
          for (const fb of (feedbackRows || []).filter((item) => item.student_id === row.id)) {
            if (fb.status === "missed") break;
            streak += 1;
          }
          return streak;
        })(),
        weeklyKm: [...new Set(own.map((workout) => workout.week))].sort((a, b) => a - b)
          .map((week) => own.filter((workout) => workout.week === week)
            .reduce((sum, workout) => sum + (workout.actualKm || 0), 0))
          .filter((km) => km > 0),
        paceHistory: (feedbackRows || [])
          .filter((item) => item.student_id === row.id && item.avg_pace_seconds)
          .map((item) => Number(item.avg_pace_seconds))
          .reverse(),
      };
    });
    const nameByStudent = new Map(data.map((row) => [row.id, row.full_name]));
    const notificationAlerts = ((notificationResult.data || []) as { id: string; student_id: string | null; kind: string; message: string; urgent: boolean; read_at: string | null; created_at: string }[])
      .map((row) => ({
        id: row.id,
        studentId: row.student_id || undefined,
        studentName: (row.student_id && nameByStudent.get(row.student_id)) || "Aluno",
        kind: row.kind as CoachAlert["kind"],
        message: row.message,
        when: new Date(row.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
        urgent: Boolean(row.urgent),
        isNew: row.kind === "novo-aluno" && !row.read_at,
      }));
    const feedbackAlerts: CoachAlert[] = profileId ? [] : (feedbackRows || []).map((row) => ({
      id: `feedback-${row.workout_id}`,
      studentId: row.student_id,
      studentName: nameByStudent.get(row.student_id) || "Aluno",
      kind: row.pain ? "dor" : row.status === "missed" ? "treino-perdido" : "feedback",
      message: row.pain || row.comment || `Treino ${row.status === "done" ? "feito" : row.status === "adapted" ? "adaptado" : "não feito"}, esforço ${row.effort ?? "-"}/10.`,
      when: new Date(row.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
      urgent: Boolean(row.pain),
    }));
    if (!profileId && !inviteResult.error) {
      const links: Record<string, string> = {};
      const pendingStudentIds = new Set(mapped.filter((student) => !student.profileId).map((student) => student.id));
      for (const invite of (inviteResult.data || []) as { email: string; code: string; student_id: string | null }[]) {
        if (invite.student_id && pendingStudentIds.has(invite.student_id) && !links[invite.email]) {
          links[invite.email] = `${window.location.origin}/?convite=${invite.code}`;
        }
      }
      setInviteLinks(links);
    }
    setAlerts(notificationResult.error ? feedbackAlerts : notificationAlerts);
    setWorkouts(loadedWorkouts);
    setStudents(mapped);
    setSelectedStudentId(mapped[0].id);
    setCurrentStudentId(mapped[0].id);
  }

  async function saveStudent(event: FormEvent) {
    event.preventDefault();
    setError("");
    const zones = {
      Z1: { pace: studentForm.z1, use: "Aquecimento e recuperação" },
      Z2: { pace: studentForm.z2, use: "Base aeróbica" },
      Z3: { pace: studentForm.z3, use: "Moderado" },
      Z4: { pace: studentForm.z4, use: "Limiar" },
      Z5: { pace: studentForm.z5, use: "Velocidade" },
    };
    const monthlyFee = Number(String(studentForm.monthlyFee).replace(",", ".")) > 0
      ? Number(String(studentForm.monthlyFee).replace(",", ".")) : MONTHLY_FEE;
    const { profile: health, error: healthError } = validateHealthProfile(studentForm);
    if (healthError) { setError(healthError); return; }
    const { birthDate, error: birthError } = validateBirthDate(studentForm.birthDate, todayInSaoPaulo());
    if (birthError) { setError(birthError); return; }
    const healthColumns = {
      injury_history: health.injuryHistory || null,
      health_conditions: health.healthConditions || null,
      weight_kg: health.weightKg ?? null,
      height_cm: health.heightCm ?? null,
      body_fat_percent: health.bodyFatPercent ?? null,
    };
    const existingBirthDate = editingId
      ? students.find((student) => student.id === editingId)?.birthDate
      : undefined;
    // Sem data e sem data anterior, nem manda a coluna: o cadastro
    // continua salvando antes de o SQL do aniversário ser executado.
    const birthColumns: { birth_date?: string | null } =
      birthDate || existingBirthDate ? { birth_date: birthDate || null } : {};
    let birthSaved = !configured || !("birth_date" in birthColumns);
    if (editingId) {
      setStudents((current) => current.map((student) => student.id === editingId ? {
        ...student, name: studentForm.name, email: studentForm.email, phone: studentForm.phone, cpf: studentForm.cpf || undefined,
        monthlyFee, frequency: studentForm.frequency, goal: studentForm.goal, level: studentForm.level, zones, ...health,
        birthDate,
      } : student));
      setNotice("Aluno atualizado.");
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const payload = {
          full_name: studentForm.name, email: studentForm.email, phone: studentForm.phone,
          cpf: studentForm.cpf || null, monthly_fee: monthlyFee,
          frequency: studentForm.frequency, goal: studentForm.goal, level: studentForm.level, zones, ...healthColumns,
        };
        let { error: updateError } = await supabase!.from("students")
          .update({ ...payload, ...birthColumns }).eq("id", editingId);
        if (updateError && isBirthdaySetupMissing(updateError) && "birth_date" in birthColumns) {
          // SQL do aniversário ainda não executado: salva o resto do
          // cadastro e avisa que só a data ficou de fora.
          ({ error: updateError } = await supabase!.from("students").update(payload).eq("id", editingId));
          if (!updateError) {
            setBirthdaySetupMessage(BIRTHDAY_SETUP_MESSAGE);
            setError("Aluno atualizado, mas a data de nascimento ainda não salvou. " + BIRTHDAY_SETUP_MESSAGE);
          }
        } else if (!updateError) {
          birthSaved = true;
          setBirthdaySetupMessage("");
        }
        if (updateError) setError(`Atualizou na tela, mas não salvou no Supabase: ${updateError.message}. Se falar de monthly_fee, execute o SQL yesplay-bloqueio-manual.sql; se falar de injury_history ou weight_kg, execute o SQL yesplay-ficha-saude.sql.`);
      }
    } else {
      const student: Student = {
        id: `aluno-${Date.now()}`, name: studentForm.name, email: studentForm.email, phone: studentForm.phone, cpf: studentForm.cpf || undefined,
        frequency: studentForm.frequency, goal: studentForm.goal, level: studentForm.level,
        monthlyFee, paymentStatus: "pendente", zones, targets: [], planned: 0, completed: 0, adapted: 0, ...health,
        birthDate,
        streak: 0, weeklyKm: [], paceHistory: [],
      };
      setStudents((current) => [...current, student]);
      setSelectedStudentId(student.id);
      setNotice(configured ? "Aluno salvo na tela. Vincule o login dele no Supabase para liberar o acesso." : "Aluno fictício cadastrado na demonstração.");
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { data: auth } = await supabase!.auth.getUser();
        if (auth.user) {
          const payload = {
            coach_id: auth.user.id, full_name: student.name, email: student.email, phone: student.phone, cpf: student.cpf || null,
            frequency: student.frequency, goal: student.goal, level: student.level, zones, monthly_fee: monthlyFee, ...healthColumns,
          };
          let { data: inserted, error: insertError } = await supabase!.from("students")
            .insert({ ...payload, ...birthColumns }).select("id").single();
          if (insertError && isBirthdaySetupMissing(insertError) && "birth_date" in birthColumns) {
            ({ data: inserted, error: insertError } = await supabase!.from("students")
              .insert(payload).select("id").single());
            if (!insertError) {
              setBirthdaySetupMessage(BIRTHDAY_SETUP_MESSAGE);
              setError("Aluno cadastrado, mas a data de nascimento ainda não salvou. " + BIRTHDAY_SETUP_MESSAGE);
            }
          } else if (!insertError) {
            birthSaved = true;
            setBirthdaySetupMessage("");
          }
          if (insertError) setError(`Não salvou no Supabase: ${insertError.message}. Se falar de injury_history ou weight_kg, execute o SQL yesplay-ficha-saude.sql.`);
          else if (inserted?.id) {
            setStudents((current) => current.map((item) => item.id === student.id ? { ...item, id: inserted.id } : item));
            setSelectedStudentId(inserted.id);
          }
        }
      }
    }
    setEditingId(null);
    setStudentForm({ ...studentForm, name: "", email: "", phone: "", cpf: "", goal: "", ...emptyHealthForm });
    // Aniversário é hoje: gera o lembrete agora, sem esperar a régua.
    if (configured && birthSaved && birthDate && isBirthdayOn(birthDate, todayInSaoPaulo())) {
      await ensureBirthdays(true);
    }
  }

  function calculateZones() {
    const { zones, error: calcError } = calculateZonesFromZ5(studentForm.z5);
    if (!zones) {
      setZoneCalcMessage({ ok: false, text: calcError || "Pace da Z5 inválido." });
      return;
    }
    setStudentForm({ ...studentForm, ...zones });
    setZoneCalcMessage({ ok: true, text: "Zonas calculadas pela Z5. Confira abaixo e ajuste na mão se quiser, antes de salvar." });
  }

  function editStudent(student: Student) {
    setZoneCalcMessage(null);
    setEditingId(student.id);
    setStudentForm({
      name: student.name || "", email: student.email || "", phone: student.phone || "", cpf: student.cpf || "",
      monthlyFee: String(studentFee(student)), frequency: student.frequency || 3, goal: student.goal || "evoluir na corrida", level: student.level || "intermediário",
      z1: student.zones?.Z1?.pace || "6'15–5'35", z2: student.zones?.Z2?.pace || "5'30–5'05",
      z3: student.zones?.Z3?.pace || "5'00–4'40", z4: student.zones?.Z4?.pace || "4'34–4'21",
      z5: student.zones?.Z5?.pace || "≤4'20",
      ...healthFormFromStudent(student),
    });
    setView("alunos");
    requestAnimationFrame(() => {
      document.getElementById("titulo-alunos")?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("aluno-nome")?.focus({ preventScroll: true });
    });
  }

  async function toggleManualBlock(student: Student) {
    const block = !student.manualBlock;
    setBusy(true); setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { error: studentError } = await supabase!.from("students")
          .update({ manual_block: block }).eq("id", student.id);
        if (studentError) throw new Error(`${studentError.message}. Se falar de manual_block, execute o SQL yesplay-bloqueio-manual.sql no Supabase.`);
        if (student.profileId) {
          const { error: profileError } = await supabase!.from("profiles")
            .update({ access_status: block ? "blocked" : "active" }).eq("id", student.profileId);
          if (profileError) throw profileError;
        }
      }
      setStudents((current) => current.map((item) => item.id === student.id
        ? { ...item, manualBlock: block, paymentStatus: block ? "bloqueado" : isStudentPaused(item) ? "pausado" : item.paymentPaid ? "pago" : item.paymentStatus === "bloqueado" ? "pendente" : item.paymentStatus }
        : item));
      setNotice(block
        ? `${student.name} bloqueado manualmente. Ele vê só a tela de pagamento até você desbloquear.`
        : `${student.name} desbloqueado. Acesso liberado.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível alterar o bloqueio.");
    } finally { setBusy(false); }
  }

  async function togglePause(student: Student) {
    const pause = !isStudentPaused(student);
    setBusy(true); setError("");
    try {
      let pausedAt: string | undefined = pause ? new Date().toISOString() : undefined;
      let billingResumeMonth: string | undefined = pause
        ? student.billingResumeMonth
        : billingResumeMonthAfter(todayInSaoPaulo());
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { data, error: rpcError } = await supabase!.rpc("set_student_paused", {
          p_student_id: student.id,
          p_paused: pause,
        });
        if (rpcError) {
          throw new Error(isPauseSetupMissing(rpcError) ? PAUSE_SETUP_MESSAGE : `Não foi possível ${pause ? "pausar" : "reativar"}: ${rpcError.message}`);
        }
        const row = Array.isArray(data) ? data[0] : data;
        pausedAt = row?.paused_at || undefined;
        billingResumeMonth = row?.billing_resume_month || billingResumeMonth;
      }
      setStudents((current) => current.map((item) => item.id === student.id
        ? {
            ...item,
            pausedAt,
            billingResumeMonth,
            paymentStatus: item.manualBlock ? "bloqueado" : pause ? "pausado" : "pendente",
            paymentPaid: pause ? false : item.paymentPaid,
          }
        : item));
      if (pause && selectedStudentId === student.id) {
        const next = creationEligibleStudents(students).find((item) => item.id !== student.id);
        if (next) setSelectedStudentId(next.id);
        setDraft(null);
      }
      setNotice(pause
        ? `${student.name} pausado. Histórico, ficha, mensagens e provas ficam guardados; sem mensalidade, sem treino novo e fora do ranking até você reativar.`
        : `${student.name} reativado com o histórico inteiro. A mensalidade volta a nascer no mês seguinte${student.manualBlock ? "; ele continua bloqueado manualmente até você tocar em Desbloquear" : ""}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível alterar a pausa.");
    } finally { setBusy(false); }
  }

  async function handleCsvFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const result = parseStudentsCsv(text);
    setCsvPreview(result);
    setError(result.errors.length ? result.errors.join(" ") : "");
    setNotice(result.students.length ? `${result.students.length} aluno(s) prontos para importar. Confira a prévia.` : "");
  }

  async function importCsvStudents() {
    if (!csvPreview?.students.length) return;
    setBusy(true);
    setError("");
    try {
      const imported: Student[] = csvPreview.students.map((input, index) => ({
        id: `importado-${Date.now()}-${index}`,
        name: input.name,
        email: input.email,
        phone: input.phone,
        frequency: input.frequency,
        goal: input.goal,
        level: input.level,
        paymentStatus: "pendente",
        zones: input.zones,
        targets: input.targets,
        planned: 0, completed: 0, adapted: 0, streak: 0, weeklyKm: [], paceHistory: [],
      }));

      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { data: auth } = await supabase!.auth.getUser();
        if (!auth.user) throw new Error("Entre como treinador antes de importar.");
        const links: Record<string, string> = {};
        for (const input of csvPreview.students) {
          const { data: student, error: insertError } = await supabase!.from("students").upsert({
            coach_id: auth.user.id,
            full_name: input.name,
            email: input.email,
            phone: input.phone,
            cpf: input.cpf || null,
            frequency: input.frequency,
            level: input.level,
            goal: input.goal,
            zones: input.zones,
            targets: input.targets,
            active: true,
          }, { onConflict: "coach_id,email" }).select("id").single();
          if (insertError || !student) throw insertError || new Error("Erro ao importar aluno.");
          const code = crypto.randomUUID().replaceAll("-", "").slice(0, 18);
          const { error: inviteError } = await supabase!.from("student_invites").insert({
            coach_id: auth.user.id,
            student_id: student.id,
            email: input.email,
            code,
          });
          if (inviteError) throw inviteError;
          links[input.email] = `${window.location.origin}/?convite=${code}`;
        }
        setInviteLinks((current) => ({ ...current, ...links }));
        await loadStudentsFromSupabase();
      } else {
        setStudents((current) => {
          const emails = new Set(imported.map((student) => student.email.toLowerCase()));
          return [...current.filter((student) => !emails.has(student.email.toLowerCase())), ...imported];
        });
      }
      setCsvPreview(null);
      setNotice(configured
        ? "Alunos importados no Supabase e convites gerados. Envie cada link somente ao aluno correspondente."
        : "Alunos importados na demonstração local. No ambiente real, a importação grava no Supabase e gera convites.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro ao importar CSV.");
    } finally {
      setBusy(false);
    }
  }

  async function createInvite(student: Student) {
    setError("");
    if (!configured) {
      const link = `${window.location.origin}/?convite=demo-${student.id}`;
      setInviteLinks((current) => ({ ...current, [student.email]: link }));
      setNotice("Link de convite de demonstração gerado. No ambiente real, ele é único, expira em 14 dias e vincula o aluno.");
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase!.auth.getUser();
      if (!auth.user) throw new Error("Entre como treinador antes de gerar convite.");
      const code = crypto.randomUUID().replaceAll("-", "").slice(0, 18);
      const { error: inviteError } = await supabase!.from("student_invites").insert({
        coach_id: auth.user.id,
        student_id: student.id,
        email: student.email,
        code,
      });
      if (inviteError) throw inviteError;
      setInviteLinks((current) => ({ ...current, [student.email]: `${window.location.origin}/?convite=${code}` }));
      setNotice(`Convite gerado para ${student.name}. Envie pelo WhatsApp somente para ele.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro ao gerar convite.");
    } finally {
      setBusy(false);
    }
  }

  async function loadVisitorInvites() {
    if (!configured) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data, error: loadError } = await supabase
      .from("coach_visitor_invites")
      .select("id, email, full_name, code, expires_at, accepted_at, accepted_by, revoked_at, created_at")
      .order("created_at", { ascending: false });
    if (loadError) {
      // Sem o SQL executado, o cartão avisa e não finge que funciona.
      setVisitorAvailable(!isVisitorAccessMissing(loadError));
      if (!isVisitorAccessMissing(loadError)) {
        setError(`Não consegui carregar os professores visitantes: ${loadError.message}`);
      }
      return;
    }
    setVisitorAvailable(true);
    setVisitorInvites((data || []).map((row) => ({
      id: row.id,
      email: row.email,
      fullName: row.full_name || "",
      code: row.code,
      expiresAt: row.expires_at,
      acceptedAt: row.accepted_at,
      acceptedBy: row.accepted_by,
      revokedAt: row.revoked_at,
      createdAt: row.created_at,
    })));
    const { data: profileRows } = await supabase
      .from("profiles")
      .select("id, access_status")
      .eq("role", "visitor");
    const access: Record<string, string> = {};
    for (const row of profileRows || []) access[row.id] = row.access_status;
    setVisitorAccess(access);
  }

  async function createVisitorInvite(event: FormEvent) {
    event.preventDefault();
    setError("");
    const formError = validateVisitorInviteForm(visitorForm.name, visitorForm.email);
    if (formError) { setError(formError); return; }
    if (!configured) {
      setError("Convite de professor visitante só no ambiente real, depois do SQL de ativação.");
      return;
    }
    setVisitorBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase!.auth.getUser();
      if (!auth.user) throw new Error("Entre como treinador antes de gerar o convite.");
      const code = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "").slice(0, 8);
      const cleanEmail = visitorForm.email.trim().toLowerCase();
      const { error: inviteError } = await supabase!.from("coach_visitor_invites").insert({
        coach_id: auth.user.id,
        email: cleanEmail,
        full_name: visitorForm.name.trim(),
        code,
      });
      if (inviteError) {
        throw new Error(isVisitorAccessMissing(inviteError)
          ? "O acesso de professor visitante ainda não foi ativado: execute o SQL yesplay-professor-visitante.sql no Supabase e tente de novo. Nenhum convite foi criado."
          : inviteError.message);
      }
      setVisitorLink(visitorInviteLink(window.location.origin, code));
      setVisitorForm({ name: "", email: "" });
      setNotice(`Convite de professor visitante gerado para ${cleanEmail}. Envie o link somente para ele: vale 14 dias e o acesso é só visualização com dados de demonstração.`);
      await loadVisitorInvites();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro ao gerar convite de professor visitante.");
    } finally {
      setVisitorBusy(false);
    }
  }

  async function visitorAction(
    invite: VisitorInvite,
    action: "bloquear" | "desbloquear" | "revogar" | "reativar",
  ) {
    setError("");
    setVisitorBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
      const rpc = action === "revogar"
        ? supabase.rpc("revoke_visitor_access", { p_invite_id: invite.id })
        : action === "reativar"
          ? supabase.rpc("reactivate_visitor_access", { p_invite_id: invite.id })
          : supabase.rpc("set_visitor_blocked", { p_invite_id: invite.id, p_blocked: action === "bloquear" });
      const { error: rpcError } = await rpc;
      if (rpcError) {
        throw new Error(isVisitorAccessMissing(rpcError)
          ? "O acesso de professor visitante ainda não foi ativado: execute o SQL yesplay-professor-visitante.sql no Supabase."
          : rpcError.message);
      }
      setNotice(
        action === "bloquear"
          ? `${invite.fullName || invite.email} bloqueado: não entra mais no app até você desbloquear.`
          : action === "desbloquear"
            ? `${invite.fullName || invite.email} desbloqueado: voltou o acesso de visualização.`
            : action === "revogar"
              ? `Acesso de ${invite.fullName || invite.email} revogado.`
              : `Acesso de ${invite.fullName || invite.email} reativado.`,
      );
      await loadVisitorInvites();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui atualizar o professor visitante.");
    } finally {
      setVisitorBusy(false);
    }
  }

  function copyDraftFromStudent() {
    if (selectedStudent && isStudentPaused(selectedStudent)) {
      setError(`${selectedStudent.name} está pausado e fica fora da Criação de treinos. Reative em Alunos para montar treino novo.`);
      return;
    }
    if (!selectedStudent || !copySourceStudent || !selectedCopyPlan) {
      setError("Escolha o aluno de origem e a planilha dele para copiar.");
      return;
    }
    if (currentKmText.trim() && currentKmValue === null) {
      setError("Confira o campo Hoje corre até (km): informe a maior distância atual, ex.: 3.");
      return;
    }
    const enteredGoalKm = goalKmText.trim() ? parseDecimalInput(goalKmText) : null;
    try {
      const copied = copyPlanToStudent({
        sourceStudent: copySourceStudent,
        targetStudent: selectedStudent,
        sourceWorkouts: selectedCopyPlan.workouts,
        startsOn: goalStartDate || todayInSaoPaulo(),
        targetLevel: selectedCreationLevel,
        currentKm: currentKmValue,
        goalKm: enteredGoalKm && Number.isFinite(enteredGoalKm) && enteredGoalKm >= 3 ? enteredGoalKm : null,
      });
      setError("");
      setPdfImport(null);
      setDraft(copied);
      setNotice(
        `Rascunho copiado de ${copySourceStudent.name} para ${selectedStudent.name}: ${copied.workouts.length} treinos, ` +
        "com as zonas do aluno de destino. Confira o resumo e as distâncias, ajuste o que precisar e aprove para publicar — nada foi publicado ainda.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui copiar essa planilha.");
    }
  }

  async function generateDraft() {
    if (!selectedStudent) return;
    if (isStudentPaused(selectedStudent)) {
      setError(`${selectedStudent.name} está pausado e fica fora da Criação de treinos. Reative em Alunos para montar treino novo.`);
      return;
    }
    if (currentKmText.trim() && currentKmValue === null) {
      setError("Confira o campo Hoje corre até (km): informe a maior distância atual, ex.: 3.");
      return;
    }
    const creationStudent: Student = { ...selectedStudent, level: selectedCreationLevel };
    const planStart = goalStartDate || todayInSaoPaulo();
    // Data de fim preenchida manda no período: só treinos entre o
    // início e o fim (ex.: resto de dezembro), sem completar meses.
    if (hasPlanEnd && planPeriod.error) {
      setError(planPeriod.error);
      return;
    }
    if (hasCreationRequest) {
      if (!creationRequest.recognized || !selectedMonthAnalysis) {
        setError(
          "Não reconheci duração, base, foco, dias da semana nem evolução na descrição. " +
          "Escreva ex.: \"crie novo treino sem base anterior voltado a melhorar pace sendo treino segunda leve, terça forte, quarta regenerativo, quinta folga, sábado longo e domingo folga\" — ou apague a descrição para gerar como antes.",
        );
        return;
      }
      // Meta: a preenchida manda; sem meta, os tetos saem do patamar
      // atual (prova alvo, objetivo escrito, hoje corre até ou maior
      // treino da última planilha), sem inventar meta nova.
      const enteredGoalKm = goalKmText.trim() ? parseDecimalInput(goalKmText) : null;
      if (goalKmText.trim() && (enteredGoalKm === null || !Number.isFinite(enteredGoalKm) || enteredGoalKm < 3 || enteredGoalKm > 100)) {
        setError("Meta inválida: informe em km, por exemplo 5, 10, 21 ou 42 (aceita vírgula, ex.: 21,1).");
        return;
      }
      const goalFromText = Number(String(creationStudent.goal || "").match(/(\d+(?:[.,]\d+)?)\s*km/i)?.[1]?.replace(",", "."));
      const requestGoalKm = enteredGoalKm && Number.isFinite(enteredGoalKm)
        ? Math.round(enteredGoalKm * 10) / 10
        : selectedTargetRace?.distanceKm
          || (Number.isFinite(goalFromText) && goalFromText >= 3 ? goalFromText : null)
          || (currentKmValue && currentKmValue > 0 ? Math.max(3, currentKmValue) : null)
          || (!creationRequest.noPreviousBase && selectedLastPlan ? Math.max(3, selectedLastPlan.biggestKm) : null)
          || 10;
      const requestEndsOn = requestEndDate || goalEndDate.trim() || undefined;
      const requestMonths = creationRequest.durationDays
        ? Math.max(1, Math.ceil(creationRequest.durationDays / 28))
        : goalInput.months || Math.max(1, Math.ceil((planPeriod.calendarWeeks || 4) / 4));
      if (requestEndDate) setGoalEndDate(requestEndDate);
      setError("");
      setPdfImport(null);
      const requestDraft = generateGoalPlan({
        student: creationStudent,
        goalKm: requestGoalKm,
        months: requestMonths,
        startsOn: planStart,
        endsOn: requestEndsOn || planEndFromDuration(planStart, 28),
        analysis: selectedMonthAnalysis,
        race: selectedTargetRace,
        currentKm: currentKmValue,
        focus: goalFocus,
        goalDate: goalDateText.trim() || undefined,
        creationRequest: {
          request: creationRequest,
          lastPlan: selectedLastPlan,
          progression: progressionFromEvolution(selectedMonthAnalysis, selectedCreationLevel),
          goalKmSource: enteredGoalKm && Number.isFinite(enteredGoalKm) ? "campo" : "inferida",
        },
      });
      setDraft(requestDraft);
      setNotice(
        `Rascunho gerado pelo seu pedido: ${creationRequest.understoodLabel.replace(/^Entendi: /, "")} ` +
        `Planilha de ${formatRaceDate(planStart)} a ${formatRaceDate(requestDraft.endsOn || planStart)}, ` +
        `${requestDraft.workouts.length} treinos. Confira o resumo do rascunho, ajuste o que precisar e aprove para publicar. ` +
        "Para o aluno continua aparecendo só a semana atual.",
      );
      return;
    }
    if (hasPlanEnd && !goalKmText.trim() && (goalMonthsText.trim() || goalDateText.trim())) {
      setError("Informe a meta (km) ou limpe os meses/data da meta para gerar só o período da planilha.");
      return;
    }
    if (hasPlanEnd && goalKmText.trim()) {
      const goalKmValue = parseDecimalInput(goalKmText);
      if (goalKmValue === null || !Number.isFinite(goalKmValue) || goalKmValue < 3 || goalKmValue > 100 || !selectedMonthAnalysis) {
        setError("Meta inválida: informe em km, por exemplo 5, 10, 21 ou 42 (aceita vírgula, ex.: 21,1).");
        return;
      }
      setError("");
      setPdfImport(null);
      const periodDraft = generateGoalPlan({
        student: creationStudent,
        goalKm: Math.round(goalKmValue * 10) / 10,
        months: Math.max(1, Math.ceil((planPeriod.calendarWeeks || 1) / 4)),
        startsOn: planStart,
        endsOn: effectiveGoalEndDate,
        analysis: selectedMonthAnalysis,
        race: selectedTargetRace,
        currentKm: currentKmValue,
        focus: goalFocus,
        goalDate: goalDateText.trim() || undefined,
      });
      setDraft(periodDraft);
      setNotice(
        `Rascunho gerado: planilha de ${formatRaceDate(planStart)} a ${formatRaceDate(effectiveGoalEndDate)}, ` +
        `${periodDraft.workouts.length} treinos, mirando ${formatDistanceKm(goalKmValue)} km ` +
        `(${GOAL_FOCUS_LABEL[goalFocus].toLowerCase()}). Confira, ajuste o que precisar e aprove para publicar. ` +
        "Para o aluno continua aparecendo só a semana atual.",
      );
      return;
    }
    if (hasPlanEnd) {
      // Sem meta, o recorte sai pelas regras do método aqui no app
      // (sem IA, para nenhum treino cair fora das datas escolhidas).
      setError("");
      setPdfImport(null);
      const studentWithZones: Student = selectedZoneAdjustment?.changed
        ? { ...creationStudent, zones: selectedZoneAdjustment.zones }
        : creationStudent;
      const periodDraft = generateCycle({
        student: studentWithZones,
        race: selectedTargetRace,
        currentKm: currentKmValue,
        startsOn: planStart,
        endsOn: effectiveGoalEndDate,
        focus: goalFocus,
      });
      setDraft(selectedZoneAdjustment?.changed
        ? { ...periodDraft, adjustedZones: selectedZoneAdjustment.zones, zoneAdjustmentLabel: selectedZoneAdjustment.label, summary: `${periodDraft.summary} ${selectedZoneAdjustment.label}` }
        : periodDraft);
      setNotice(
        `Rascunho gerado: planilha de ${formatRaceDate(planStart)} a ${formatRaceDate(effectiveGoalEndDate)}, ` +
        `${periodDraft.workouts.length} treinos. Confira, ajuste o que precisar e aprove para publicar. ` +
        "Para o aluno continua aparecendo só a semana atual.",
      );
      return;
    }
    // Com meta e prazo preenchidos, gera o período inteiro em cima da
    // média do último mês (regras do método, aqui no app; a ficha de
    // saúde não sai daqui). Sem meta, o ciclo de 4–5 semanas como antes.
    if (goalKmText.trim() || goalMonthsText.trim() || goalDateText.trim()) {
      if (!goalInput.goalKm || !goalInput.months || !selectedMonthAnalysis) {
        setError(goalInput.error || "Confira a meta e os meses de preparação.");
        return;
      }
      setError("");
      setPdfImport(null);
      setDraft(generateGoalPlan({
        student: creationStudent,
        goalKm: goalInput.goalKm,
        months: goalInput.months,
        startsOn: goalStartDate || todayInSaoPaulo(),
        analysis: selectedMonthAnalysis,
        race: selectedTargetRace,
        currentKm: currentKmValue,
        focus: goalFocus,
        goalDate: goalInput.goalDate,
      }));
      setNotice(
        `Rascunho do período gerado: meta de ${formatDistanceKm(goalInput.goalKm)} km` +
        `${goalInput.goalDate ? ` em ${formatGoalDateLabel(goalInput.goalDate)}` : ""} ` +
        `(${GOAL_FOCUS_LABEL[goalFocus].toLowerCase()}) em ${goalInput.months} ${goalInput.months === 1 ? "mês" : "meses"} ` +
        `(${goalInput.months * 4} semanas). Confira semana a semana, ajuste o que precisar e aprove para publicar. ` +
        "Para o aluno continua aparecendo só a semana atual.",
      );
      return;
    }
    setBusy(true);
    setError("");
    const studentWithAdjustedZones: Student = selectedZoneAdjustment?.changed
      ? { ...creationStudent, zones: selectedZoneAdjustment.zones }
      : creationStudent;
    const withZoneAdjustment = (draft: CycleDraft): CycleDraft => selectedZoneAdjustment?.changed
      ? {
          ...draft,
          adjustedZones: selectedZoneAdjustment.zones,
          zoneAdjustmentLabel: selectedZoneAdjustment.label,
          summary: `${draft.summary} ${selectedZoneAdjustment.label}`,
        }
      : draft;
    try {
      const recentFeedback = workouts
        .filter((workout) => workout.studentId === selectedStudent.id && workout.feedback)
        .map((workout) => workout.feedback)
        .join(" | ");
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: await authHeaders(),
        // Ficha de saúde não sai do app: o aviso ao treinador é local, na tela do rascunho.
        body: JSON.stringify({
          student: { ...studentWithAdjustedZones, injuryHistory: undefined, healthConditions: undefined, weightKg: undefined, heightCm: undefined, bodyFatPercent: undefined, cpf: undefined },
          feedbackNote: recentFeedback || undefined,
          race: selectedTargetRace || undefined,
          currentKm: currentKmValue || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Não foi possível gerar o rascunho.");
      setDraft(withZoneAdjustment(data.draft));
      setNotice(data.configured ? "Rascunho revisado pela IA. Confira e aprove antes de publicar." : "Rascunho gerado pelas regras do método YesPlay. Confira e aprove antes de publicar.");
      if (data.warning) setError(data.warning);
    } catch (caught) {
      setDraft(withZoneAdjustment(generateCycle({ student: studentWithAdjustedZones, race: selectedTargetRace, currentKm: currentKmValue })));
      setError(caught instanceof Error ? caught.message : "IA indisponível; usei o gerador por regras.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePdfFile(file: File | undefined) {
    if (!file || !selectedStudent) return;
    setBusy(true);
    setError("");
    try {
      // O PDF é lido aqui no navegador; nada é enviado para fora do app.
      const result = await importWorkoutsPdf(file, selectedStudent.id);
      setPdfImport({ ...result, fileName: file.name });
      setDraft(result.draft);
      const athleteWarning = result.athleteName
        && !selectedStudent.name.toLowerCase().includes(result.athleteName.split(" ")[0].toLowerCase())
        ? ` Atenção: no PDF está escrito atleta "${result.athleteName}" e o aluno escolhido é ${selectedStudent.name}. Confira se é o PDF certo.`
        : "";
      setNotice(result.recognized
        ? `PDF lido: ${result.draft.workouts.length} treinos em ${result.draft.weeks} semanas para ${selectedStudent.name}. Confira o rascunho abaixo, ajuste o que precisar e só então aprove e publique.${athleteWarning}`
        : `PDF lido, mas a tabela não foi reconhecida. O texto inteiro está no rascunho para você ajustar na mão antes de publicar.${athleteWarning}`);
      if (result.warnings.length) setError(result.warnings.join(" "));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui ler esse PDF.");
    } finally {
      setBusy(false);
    }
  }

  async function approveDraft() {
    if (!draft || !selectedStudent) return;
    if (isStudentPaused(selectedStudent)) {
      setError(`${selectedStudent.name} está pausado: não publica treino novo enquanto estiver pausado. Reative em Alunos primeiro.`);
      return;
    }
    const published = { ...draft, status: "publicado" as const };
    const cycleTitle = published.title || `Ciclo de ${published.weeks} semanas`;
    const cycleStartsOn = published.startsOn || new Date().toISOString().slice(0, 10);
    const localPublished = published.workouts.map((workout) => ({
      ...workout, distanceKm: workoutTotalKm(workout), cycleTitle, cycleStartsOn,
    }));
    // Zonas ajustadas pela análise do mês só entram no cadastro agora,
    // na publicação aprovada; rascunho descartado não altera nada.
    const zonesToSave = zonesToSaveOnPublish(published);
    setError("");

    let insertedRows: { id: string; week_number: number; weekday: string; scheduled_on: string | null; title: string }[] = [];
    let savedCycleId: string | null = null;
    let weeksCappedNotice = "";
    if (configured) {
      // Salva primeiro, anuncia depois: se o banco recusar, nada de
      // "Ciclo publicado" — o rascunho fica na tela para tentar de novo.
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase!.auth.getUser();
      if (!auth.user) {
        setError(cyclePublishFailureMessage(selectedStudent.name));
        return;
      }
      const insertCycle = (weeks: number) => supabase!.from("training_cycles").insert({
        student_id: selectedStudent.id, coach_id: auth.user!.id,
        title: cycleTitle, goal: selectedStudent.goal,
        weeks, starts_on: cycleStartsOn,
        status: "published", source: published.source,
        summary: published.summary, approved_at: new Date().toISOString(),
      }).select("id").single();
      let { data: cycle, error: cycleError } = await insertCycle(cycleWeeksForDatabase(published.weeks));
      if ((cycleError || !cycle) && isCycleWeeksConstraintError(cycleError?.message)) {
        // Banco ainda com a faixa antiga (1..12 semanas): tenta de novo
        // com o teto antigo no metadado weeks para não perder a
        // publicação; título/resumo guardam o período real e nenhum
        // treino se perde. O SQL yesplay-ciclo-semanas.sql alarga a faixa.
        ({ data: cycle, error: cycleError } = await insertCycle(legacyCycleWeeks(published.weeks)));
        if (!cycleError && cycle) {
          weeksCappedNotice = " Obs.: o banco ainda limita o registro do ciclo a 12 semanas; os treinos salvaram todos, mas execute o SQL yesplay-ciclo-semanas.sql quando puder para o período longo ficar registrado certo.";
        }
      }
      if (cycleError || !cycle) {
        setError(cyclePublishFailureMessage(selectedStudent.name));
        return;
      }
      savedCycleId = cycle.id;
      const { data: inserted, error: workoutsError } = await supabase!.from("workouts").insert(
        published.workouts.map((workout) => ({
          cycle_id: cycle.id, student_id: selectedStudent.id, week_number: workout.week,
          weekday: workout.weekday, title: workout.title, workout_type: workout.type,
          description: workout.description, planned_km: workoutTotalKm(workout),
          scheduled_on: workout.scheduledOn || null,
        })),
      ).select("id, week_number, weekday, scheduled_on, title");
      if (workoutsError) {
        // Desfaz o ciclo vazio para não deixar publicação fantasma.
        await supabase!.from("training_cycles").delete().eq("id", cycle.id);
        setError(cyclePublishFailureMessage(selectedStudent.name));
        return;
      }
      insertedRows = inserted ?? [];
      if (zonesToSave) {
        const { error: zonesError } = await supabase!.from("students")
          .update({ zones: zonesToSave }).eq("id", selectedStudent.id);
        if (zonesError) {
          setError(`Ciclo publicado, mas as zonas novas não salvaram no cadastro: ${zonesError.message}`);
        }
      }
    }

    // Só agora, com tudo salvo (ou em modo demonstração), a tela mostra
    // publicado e o rascunho sai.
    setWorkouts((current) => [...current, ...localPublished]);
    setStudents((current) => current.map((student) => student.id === selectedStudent.id
      ? {
          ...student,
          planned: student.planned + published.workouts.length,
          ...(zonesToSave ? { zones: zonesToSave } : {}),
        }
      : student));
    setDraft(null);
    setNotice(
      `Ciclo publicado para ${selectedStudent.name}. O aluno vê a semana atual em Minha semana; você revê e edita em Treinos do aluno.` +
      (zonesToSave ? ` Zonas novas gravadas no cadastro: Z5 ${zonesToSave.Z5.pace}.` : "") +
      weeksCappedNotice,
    );
    if (savedCycleId && insertedRows.length) {
      // Troca os ids locais pelos ids reais do banco, para o treinador
      // já conseguir editar o treino publicado sem recarregar a página.
      const rows = [...insertedRows];
      const idByLocalId = new Map<string, string>();
      for (const workout of localPublished) {
        const index = rows.findIndex((row) =>
          row.week_number === workout.week && row.weekday === workout.weekday
          && (row.scheduled_on || undefined) === workout.scheduledOn && row.title === workout.title);
        const row = index >= 0 ? rows.splice(index, 1)[0] : rows.shift();
        if (row) idByLocalId.set(workout.id, row.id);
      }
      setWorkouts((current) => current.map((workout) => idByLocalId.has(workout.id)
        ? { ...workout, id: idByLocalId.get(workout.id)!, cycleId: savedCycleId! }
        : workout));
    }
  }

  function startEditPublishedWorkout(workout: Workout) {
    setError("");
    setEditingWorkoutId(workout.id);
    setWorkoutEditForm({
      title: workout.title,
      scheduledOn: workout.scheduledOn || "",
      distanceKm: String(workoutTotalKm(workout)).replace(".", ","),
      description: workout.description,
    });
  }

  async function savePublishedWorkout(workout: Workout) {
    const result = validatePublishedWorkoutEdit(workoutEditForm, workout.weekday);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    const { edit } = result;
    setWorkoutEditBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { data, error: updateError } = await supabase!
          .from("workouts")
          .update({
            title: edit.title,
            scheduled_on: edit.scheduledOn || null,
            weekday: edit.weekday,
            planned_km: edit.distanceKm,
            description: edit.description,
          })
          .eq("id", workout.id)
          .eq("student_id", workout.studentId)
          .select("id")
          .single();
        if (updateError || !data) {
          throw new Error(updateError?.message || "o treino não foi encontrado no banco. Recarregue a página e tente de novo.");
        }
      }
      // Avisa o aluno em Mensagens quando o treino editado é de hoje em
      // diante (ou sem data): sem isso, ele só perceberia a mudança se
      // reabrisse Minha semana e notasse a diferença. É best-effort —
      // se o aviso falhar, a edição continua salva e o notice só diz
      // que não deu para avisar, sem parecer que a edição falhou.
      // Treino passado não gera mensagem (correção retroativa).
      const noticeMessage = publishedWorkoutEditNoticeMessage(edit);
      let studentNotified = false;
      let notifyFailed = false;
      if (noticeMessage) {
        if (!configured) {
          setMessages((current) => [...current, {
            id: `msg-${Date.now()}`, studentId: workout.studentId, senderRole: "coach" as const,
            body: noticeMessage, createdAt: new Date().toISOString(), readAt: null,
          }]);
          studentNotified = true;
        } else {
          try {
            const supabase = getSupabaseBrowserClient();
            if (!supabase) throw new Error("Supabase não configurado neste ambiente.");
            let profileId = myProfileId;
            if (!profileId) {
              const { data: auth } = await supabase.auth.getUser();
              profileId = auth.user?.id || "";
            }
            if (!profileId) throw new Error("Não consegui identificar seu login.");
            const { data, error: insertError } = await supabase.from("messages").insert({
              student_id: workout.studentId,
              coach_id: profileId,
              sender_role: "coach",
              sender_profile_id: profileId,
              body: noticeMessage,
            }).select("id, student_id, sender_role, body, created_at, read_at").single();
            if (insertError || !data) {
              if (isMessagesTableMissing(insertError)) setMessagesAvailable(false);
              throw new Error(insertError?.message || "erro desconhecido ao avisar o aluno");
            }
            setMessagesAvailable(true);
            setMessages((current) => [...current.filter((message) => message.id !== data.id), {
              id: data.id, studentId: data.student_id, senderRole: data.sender_role,
              body: data.body, createdAt: data.created_at, readAt: data.read_at,
            }]);
            // Push de treino atualizado: toque abre Minha semana.
            void notifyPush("treino-atualizado", data.id);
            studentNotified = true;
          } catch {
            notifyFailed = true;
          }
        }
      }
      // Só muda na tela depois de salvar: feedback, evolução e ranking
      // continuam como estavam, muda só o treino planejado.
      setWorkouts((current) => current.map((item) =>
        item.id === workout.id ? applyPublishedWorkoutEdit(item, edit) : item));
      setEditingWorkoutId(null);
      setNotice(
        `Treino atualizado: ${edit.title} (${formatWorkoutDate(edit.scheduledOn)}).` +
        (studentNotified
          ? " Avisei o aluno em Mensagens: aparece como não lida para ele no app."
          : notifyFailed
            ? " Não deu para avisar o aluno em Mensagens — vale mandar um recado para ele conferir Minha semana."
            : " O aluno vê a mudança na semana dele."),
      );
    } catch (caught) {
      setError(`Não consegui salvar a edição: ${caught instanceof Error ? caught.message : "erro desconhecido"}`);
    } finally {
      setWorkoutEditBusy(false);
    }
  }

  async function handleWatchFile(file: File | undefined) {
    if (!file) return;
    setError("");
    try {
      const workout = await parseWatchFile(file);
      const importedLine =
        `Importado do relógio: ${workout.distanceKm.toFixed(2).replace(".", ",")} km em ${formatDuration(workout.durationSeconds)}` +
        (workout.avgHeartRate ? `, FC média ${workout.avgHeartRate} bpm` : "") + ".";
      setFeedback((current) => ({
        ...current,
        status: current.status === "nao-feito" ? "feito" : current.status,
        actualKm: workout.distanceKm.toFixed(2).replace(".", ","),
        pace: formatWatchPace(workout.paceSecondsPerKm),
        comment: current.comment.includes("Importado do relógio:")
          ? current.comment.replace(/Importado do relógio:[^\n]*/, importedLine)
          : [current.comment.trim(), importedLine].filter(Boolean).join("\n"),
      }));
      setFeedbackSent(false);
      setNotice(
        `Treino do relógio importado: ${workout.distanceKm.toFixed(2).replace(".", ",")} km, ` +
        `pace ${formatWatchPace(workout.paceSecondsPerKm)}. Confira, marque o esforço e envie o feedback.`,
      );
    } catch (watchError) {
      setError(watchError instanceof Error ? watchError.message : "Não consegui ler esse arquivo do relógio.");
    }
  }

  function updateFeedback(patch: Partial<typeof feedback>) {
    setFeedbackSent(false);
    setFeedback((current) => ({ ...current, ...patch }));
  }

  // Abrir o formulário já no treino escolhido e preenchido com o que
  // está salvo — é assim que o aluno completa esforço/dor do treino
  // que veio do Strava (já feito, fora do "próximo pendente").
  function openFeedbackEditor(workout: Workout) {
    setFeedback(feedbackFormFromWorkout(workout));
    setFeedbackSent(false);
    setFeedbackSuccess("");
    setError("");
    document.getElementById("como-foi-treino")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function submitFeedback(event: FormEvent) {
    event.preventDefault();
    // Sem treino escolhido, só cai em pendente de hoje ou de dia passado:
    // no domingo a semana visível já é a seguinte e o primeiro pendente
    // é o de segunda — feedback de hoje nunca entra em treino futuro.
    const workout = studentFeedbackWorkouts.find((item) => item.id === feedback.workoutId)
      || studentFeedbackWorkouts.find((item) => item.status === "pendente");
    if (!workout) {
      setError("Nenhum treino pendente para registrar.");
      return;
    }
    if (feedbackBusy || feedbackSent) return;
    const isFeedbackUpdate = hasPostedFeedback(workout);
    setFeedbackBusy(true);
    setFeedbackSuccess("");
    setError("");
    if (configured) {
      const supabase = getSupabaseBrowserClient();
      const dbStatus = feedback.status === "feito" ? "done" : feedback.status === "adaptado" ? "adapted" : "missed";
      const preserved = preservedFeedbackNumbers(workout, feedback, parsePaceToSeconds);
      const { error: feedbackError } = await supabase!.from("workout_feedback").upsert({
        workout_id: workout.id,
        student_id: currentStudent.id,
        status: dbStatus,
        actual_km: preserved.actualKm,
        avg_pace_seconds: preserved.avgPaceSeconds,
        effort: feedback.effort,
        pain: feedback.pain || null,
        comment: feedback.comment || null,
      }, { onConflict: "workout_id" });
      if (feedbackError) {
        // Falhou: erro visível junto do formulário, sem aviso de sucesso.
        setError(`Não consegui enviar o feedback: ${feedbackError.message}. Confira a internet e toque em enviar de novo.`);
        setFeedbackBusy(false);
        document.getElementById("como-foi-treino")?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      await supabase!.from("workouts").update({ status: dbStatus }).eq("id", workout.id);
      const { data: studentRow } = await supabase!.from("students").select("coach_id").eq("id", currentStudent.id).maybeSingle();
      if (studentRow?.coach_id && !isFeedbackUpdate) {
        await supabase!.from("coach_notifications").insert({
          coach_id: studentRow.coach_id,
          student_id: currentStudent.id,
          kind: feedback.pain ? "dor" : feedback.status === "nao-feito" ? "treino-perdido" : "feedback",
          message: feedback.pain || feedback.comment || `Treino ${statusLabel[feedback.status].toLowerCase()}, esforço ${feedback.effort}/10.`,
          urgent: Boolean(feedback.pain),
        });
      }
      // Push para o treinador só no feedback novo, sem dor/comentário.
      if (!isFeedbackUpdate) void notifyPush("feedback", workout.id);
    }
    const savedNumbers = preservedFeedbackNumbers(workout, feedback, parsePaceToSeconds);
    setWorkouts((current) => current.map((item) => item.id === workout.id ? {
      ...item, status: feedback.status, actualKm: savedNumbers.actualKm ?? undefined,
      actualPace: feedback.pace ? `${feedback.pace.replace(/\/km$/, "")}/km` : item.actualPace,
      actualPaceSeconds: savedNumbers.avgPaceSeconds ?? undefined,
      feedbackAt: new Date().toISOString(), effort: feedback.effort,
      pain: feedback.pain || undefined, feedback: feedback.comment || undefined,
    } : item));
    setStudents((current) => current.map((student) => {
      if (student.id !== currentStudent.id) return student;
      return {
        ...student,
        completed: student.completed + (workout.status === "pendente" && feedback.status === "feito" ? 1 : 0),
        completedThisMonth: (student.completedThisMonth ?? 0) +
          (workout.status === "pendente" && (feedback.status === "feito" || feedback.status === "adaptado") && workout.scheduledOn?.startsWith(todayInSaoPaulo().slice(0, 7)) ? 1 : 0),
        adapted: student.adapted + (workout.status === "pendente" && feedback.status === "adaptado" ? 1 : 0),
        streak: feedback.status === "nao-feito" ? 0 : workout.status === "pendente" ? student.streak + 1 : student.streak,
      };
    }));
    const kind: CoachAlert["kind"] = feedback.pain ? "dor" : feedback.status === "nao-feito" ? "treino-perdido" : "feedback";
    // Atualizar feedback não gera alerta novo: sem contar em dobro.
    if (!isFeedbackUpdate) setAlerts((current) => [{
      id: `alerta-${Date.now()}`, studentId: currentStudent.id, studentName: currentStudent.name, kind,
      message: feedback.pain || feedback.comment || `Treino ${statusLabel[feedback.status].toLowerCase()}, esforço ${feedback.effort}/10.`,
      when: "agora", urgent: Boolean(feedback.pain),
    }, ...current]);
    setFeedbackSuccess(feedbackSuccessMessage(feedback.status, isFeedbackUpdate));
    setFeedbackSent(true);
    setFeedbackBusy(false);
    setFeedback({ ...feedback, workoutId: workout.id });
  }

  async function sendWhatsApp(student: Student, text: string, template = "lembrete_mensalidade") {
    setBusy(true);
    try {
      const response = await fetch("/api/whatsapp", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({
          phone: student.phone, template, fallbackText: text,
          parameters: [student.name.replace(" (demo)", ""), formatBRL(studentFee(student)), `dia ${studentBillingSettings(billingSettings, student.billingDueDay).dueDay}`],
        }),
      });
      const data = await response.json();
      if (data.sent) setNotice(`WhatsApp enviado para ${student.name}.`);
      else if (data.fallbackUrl) {
        window.open(data.fallbackUrl, "_blank", "noopener,noreferrer");
        setNotice("WhatsApp oficial ainda não configurado: abri a mensagem pronta no wa.me.");
      } else setError(data.message || "Não foi possível enviar.");
    } catch {
      setError("Não foi possível chamar o WhatsApp agora.");
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(label);
    } catch {
      setError("Não consegui copiar automaticamente. Toque no código, selecione tudo e copie na mão.");
    }
  }

  async function saveBillingSettings(event: FormEvent) {
    event.preventDefault();
    const { settings, error: validationError } = validateBillingSettings(billingForm);
    if (validationError || !settings) { setError(validationError || "Confira a data e o dia do vencimento."); return; }
    setBillingBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { error: saveError } = await supabase!.from("billing_settings").upsert({
          id: 1,
          billing_start_date: settings.billingStartDate,
          due_day: settings.dueDay,
          updated_at: new Date().toISOString(),
          updated_by: myProfileId || null,
        }, { onConflict: "id" });
        if (saveError) {
          throw new Error(
            `Não consegui salvar a configuração da cobrança: ${saveError.message}. ` +
            "Se falar que a tabela billing_settings não existe, execute uma vez o SQL yesplay-mensalidade-janeiro-2027.sql no Supabase. " +
            "Enquanto isso, vale o padrão: cobrança ativa a partir de janeiro de 2027, vencimento dia 10.",
          );
        }
        setBillingSettingsAvailable(true);
      }
      setBillingSettings(settings);
      setPixCharge(null);
      setNotice(
        `Configuração salva: cobrança ativa a partir de ${formatBillingDate(settings.billingStartDate)} ` +
        `(${billingStartLabel(settings)}), vencimento dia ${settings.dueDay} e bloqueio 15 dias depois do vencimento.`,
      );
      if (configured) await loadStudentsFromSupabase();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível salvar a configuração da cobrança.");
    } finally {
      setBillingBusy(false);
    }
  }

  // Ciclo deste aluno: dia próprio manda; sem ele, o dia geral.
  function studentCycle(student: Student) {
    return studentBillingCycleState(billingSettings, student.billingDueDay, todayInSaoPaulo(), false);
  }

  async function saveStudentDueDay(student: Student, text: string) {
    const { dueDay, error: validationError } = validateStudentDueDay(text);
    if (validationError) {
      setDueDayMessage((current) => ({ ...current, [student.id]: validationError }));
      return;
    }
    setDueDayBusyId(student.id);
    setDueDayMessage((current) => ({ ...current, [student.id]: "" }));
    try {
      let savedDay: number | null = dueDay ?? null;
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { data: updated, error: updateError } = await supabase!
          .from("students")
          .update({ billing_due_day: dueDay ?? null })
          .eq("id", student.id)
          .select("id, billing_due_day");
        if (updateError) {
          throw new Error(
            isStudentDueDaySetupMissing(updateError)
              ? STUDENT_DUE_DAY_SETUP_MESSAGE
              : `Não consegui salvar o vencimento de ${student.name}: ${updateError.message}`,
          );
        }
        if (!updated?.length) {
          throw new Error(`Não consegui salvar o vencimento de ${student.name}: o banco não confirmou a troca. Recarregue a página e tente de novo.`);
        }
        // Relê o banco antes de anunciar: confirmação só com o valor gravado.
        const { data: reread, error: rereadError } = await supabase!
          .from("students").select("billing_due_day").eq("id", student.id).maybeSingle();
        if (rereadError || !reread) {
          throw new Error(`Salvei, mas não consegui reler o vencimento de ${student.name} para confirmar. Recarregue a página e confira em Pagamentos.`);
        }
        savedDay = normalizeStudentDueDay(reread.billing_due_day);
        // A cobrança do ciclo atual (se já nasceu e não foi paga) passa a
        // vencer no dia novo; paga/adiantada não é mexida.
        const cycle = studentBillingCycleState(billingSettings, savedDay, todayInSaoPaulo(), false);
        await supabase!
          .from("payments")
          .update({ due_date: cycle.dueDate })
          .eq("student_id", student.id)
          .eq("reference_month", cycle.referenceMonth)
          .neq("status", "paid");
      }
      setStudents((current) =>
        current.map((item) => (item.id === student.id ? { ...item, billingDueDay: savedDay } : item)),
      );
      setDueDayForm((current) => ({ ...current, [student.id]: savedDay ? String(savedDay) : "" }));
      setDueDayMessage((current) => ({
        ...current,
        [student.id]: savedDay
          ? `Salvo ✓ ${student.name} agora vence dia ${savedDay} todo mês (avisos e bloqueio acompanham).`
          : `Salvo ✓ ${student.name} voltou ao dia geral de vencimento (dia ${billingSettings.dueDay}).`,
      }));
      if (configured) await loadStudentsFromSupabase();
    } catch (caught) {
      setDueDayMessage((current) => ({
        ...current,
        [student.id]: caught instanceof Error ? caught.message : "Não foi possível salvar o vencimento deste aluno.",
      }));
    } finally {
      setDueDayBusyId("");
    }
  }

  async function createPix(student: Student) {
    const cycle = studentCycle(student);
    if (isBillingExemptForMonth(student, cycle.referenceMonth)) {
      setPixCharge(null);
      setNotice(isStudentPaused(student)
        ? `${student.name} está pausado: sem mensalidade enquanto estiver pausado.`
        : `A mensalidade de ${student.name} volta em ${student.billingResumeMonth ? billingReferenceLabel(student.billingResumeMonth) : "o mês seguinte à reativação"}. Nada a pagar neste mês.`);
      return;
    }
    if (!billingActive) {
      setPixCharge(null);
      setNotice(`A mensalidade começa em ${billingStartLabel(billingSettings)}. Ainda não há Pix para gerar.`);
      return;
    }
    setBusy(true);
    setError("");
    const now = new Date();
    const referenceLabel = billingReferenceLabel(cycle.dueDate);
    const amount = studentFee(student);
    // Sem Asaas configurado, o caminho padrão é o Pix direto do treinador:
    // código gerado no próprio app, sem taxa e sem mensagem técnica.
    const showDirectPix = () => {
      setPixCharge({
        studentId: student.id,
        studentName: student.name,
        amount,
        payload: buildStudentMonthlyPix(student.id, amount, new Date(`${cycle.dueDate}T12:00:00`)),
        source: "direto",
        referenceLabel,
      });
      setNotice(`Pix de ${formatBRL(amount)} gerado para ${student.name}. Pague pelo QR Code, pelo copia e cola ou pela chave do treinador.`);
    };
    try {
      if (!configured) {
        showDirectPix();
        return;
      }
      const response = await fetch("/api/asaas/charge", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({
          studentId: student.id,
          customerId: student.asaasCustomerId,
          name: student.name, email: student.email, phone: student.phone, cpf: student.cpf, amount,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.configured === false) {
        showDirectPix();
        return;
      }
      if (!response.ok) throw new Error(data.message || "Não foi possível gerar o Pix agora. Tente de novo ou fale com o treinador.");
      setPixCharge({
        studentId: student.id,
        studentName: student.name,
        amount: Number(data.amount) > 0 ? Number(data.amount) : amount,
        payload: data.pixCopyPaste,
        source: "asaas",
        referenceLabel,
        qrImageBase64: data.pixQrCodeBase64,
      });
      setNotice(`Pix gerado para ${student.name}. A confirmação do pagamento chega automaticamente.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro ao gerar Pix. Tente de novo ou fale com o treinador.");
    } finally {
      setBusy(false);
    }
  }

  async function notifyPayment(student: Student) {
    const cycle = studentCycle(student);
    if (isBillingExemptForMonth(student, cycle.referenceMonth)) {
      setNotice("Você está pausado ou no mês da volta: não há mensalidade a pagar agora.");
      return;
    }
    if (!billingActive) {
      setNotice(`A mensalidade começa em ${billingStartLabel(billingSettings)}. Ainda não há nada a pagar.`);
      return;
    }
    const noticeKey = `${student.id}-${cycle.referenceMonth}`;
    if (paidNoticeKey === noticeKey) return;
    const referenceLabel = billingReferenceLabel(cycle.dueDate);
    const message = `${student.name} informou que pagou a mensalidade de ${referenceLabel} (${formatBRL(studentFee(student))}) pelo Pix direto. Confira na sua conta e marque como paga em Pagamentos para liberar o acesso.`;
    setBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { data: studentRow, error: studentError } = await supabase!
          .from("students").select("coach_id").eq("id", student.id).maybeSingle();
        if (studentError || !studentRow?.coach_id) {
          throw new Error("Não consegui avisar o treinador agora. Chame ele no WhatsApp e envie o comprovante.");
        }
        const { data: paymentNotice, error: notificationError } = await supabase!.from("coach_notifications").insert({
          coach_id: studentRow.coach_id,
          student_id: student.id,
          kind: "pagamento",
          message,
          urgent: Boolean(student.manualBlock) || student.paymentStatus === "bloqueado",
        }).select("id").single();
        if (notificationError) {
          throw new Error("Não consegui avisar o treinador agora. Chame ele no WhatsApp e envie o comprovante.");
        }
        if (paymentNotice?.id) void notifyPush("pagamento", paymentNotice.id);
      } else {
        setAlerts((current) => [{
          id: `pagamento-${Date.now()}`, studentId: student.id, studentName: student.name, kind: "pagamento" as const,
          message, when: "agora", urgent: student.paymentStatus === "bloqueado",
        }, ...current]);
      }
      setPaidNoticeKey(noticeKey);
      setNotice("Treinador avisado. Assim que ele conferir o Pix na conta, ele marca como pago e libera seu acesso.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui avisar o treinador agora.");
    } finally {
      setBusy(false);
    }
  }

  async function markPaymentPaid(student: Student) {
    const cycle = studentCycle(student);
    if (isBillingExemptForMonth(student, cycle.referenceMonth)) {
      setNotice(isStudentPaused(student)
        ? `${student.name} está pausado: não há mensalidade para marcar como paga.`
        : `A mensalidade de ${student.name} só volta em ${student.billingResumeMonth ? billingReferenceLabel(student.billingResumeMonth) : "o mês seguinte à reativação"}.`);
      return;
    }
    // Pagamento antecipado pode ser marcado mesmo antes do início da
    // cobrança (ex.: pagou em dezembro a mensalidade de janeiro):
    // assim a régua de avisos não cobra quem já pagou.
    setBusy(true);
    setError("");
    try {
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const now = new Date();
        const { error: paymentError } = await supabase!.from("payments").upsert({
          student_id: student.id,
          reference_month: cycle.referenceMonth,
          amount_brl: studentFee(student),
          due_date: cycle.dueDate,
          status: "paid",
          paid_at: now.toISOString(),
        }, { onConflict: "student_id,reference_month" });
        if (paymentError) throw new Error(`Não consegui marcar como paga: ${paymentError.message}`);
        // Bloqueio manual é soberano: marcar pago não desbloqueia sozinho.
        if (!student.manualBlock && student.profileId) {
          const { error: profileError } = await supabase!.from("profiles")
            .update({ access_status: "active" }).eq("id", student.profileId);
          if (profileError) throw new Error(`Mensalidade marcada como paga, mas não consegui liberar o acesso: ${profileError.message}`);
        }
      }
      setStudents((current) => current.map((item) => item.id === student.id
        ? { ...item, paymentPaid: true, paymentStatus: item.manualBlock ? "bloqueado" : isStudentPaused(item) ? "pausado" : "pago" }
        : item));
      setPaidReportedByStudent((current) => {
        const next = { ...current };
        delete next[student.id];
        return next;
      });
      setNotice(student.manualBlock
        ? `Mensalidade de ${student.name} marcada como paga. Ele continua bloqueado manualmente até você tocar em Desbloquear.`
        : billingActive
          ? `Mensalidade de ${student.name} marcada como paga e acesso liberado.`
          : `Mensalidade de ${student.name} marcada como paga adiantada. Ele não recebe aviso de cobrança neste ciclo.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível marcar a mensalidade como paga.");
    } finally {
      setBusy(false);
    }
  }

  async function saveMyHealth(event: FormEvent) {
    event.preventDefault();
    if (!currentStudent) return;
    setError("");
    const { profile: health, error: healthError } = validateHealthProfile(healthForm);
    if (healthError) { setError(healthError); return; }
    const { birthDate, error: birthError } = validateBirthDate(healthForm.birthDate, todayInSaoPaulo());
    if (birthError) { setError(birthError); return; }
    setBusy(true);
    try {
      let birthSaved = !configured;
      if (configured) {
        const supabase = getSupabaseBrowserClient();
        const { error: rpcError } = await supabase!.rpc("update_my_health_profile", {
          p_injury_history: health.injuryHistory || null,
          p_health_conditions: health.healthConditions || null,
          p_weight_kg: health.weightKg ?? null,
          p_height_cm: health.heightCm ?? null,
          p_body_fat_percent: health.bodyFatPercent ?? null,
          p_birth_date: birthDate || null,
        });
        if (rpcError && isBirthdaySetupMissing(rpcError)) {
          // SQL do aniversário ainda não executado: a ficha antiga
          // continua salvando; só a data de nascimento fica de fora.
          const { error: legacyError } = await supabase!.rpc("update_my_health_profile", {
            p_injury_history: health.injuryHistory || null,
            p_health_conditions: health.healthConditions || null,
            p_weight_kg: health.weightKg ?? null,
            p_height_cm: health.heightCm ?? null,
            p_body_fat_percent: health.bodyFatPercent ?? null,
          });
          if (legacyError) throw new Error(`${legacyError.message}. Se falar que a função não existe, peça ao treinador para executar o SQL yesplay-ficha-saude.sql no Supabase.`);
          if ((birthDate || "") !== (currentStudent.birthDate || "")) {
            setStudents((current) => current.map((student) => student.id === currentStudent.id ? { ...student, ...health } : student));
            setNotice("Ficha de saúde atualizada. Só você e seu treinador veem esses dados.");
            setError("A data de nascimento ainda não salvou: peça ao treinador para executar o SQL yesplay-aniversario-aluno.sql no Supabase.");
            return;
          }
          birthSaved = true;
        } else if (rpcError) {
          throw new Error(`${rpcError.message}. Se falar que a função não existe, peça ao treinador para executar o SQL yesplay-ficha-saude.sql no Supabase.`);
        } else {
          birthSaved = true;
        }
      }
      setStudents((current) => current.map((student) => student.id === currentStudent.id ? { ...student, ...health, birthDate } : student));
      setNotice("Ficha de saúde atualizada. Só você e seu treinador veem esses dados.");
      // Aniversário é hoje: o lembrete do treinador nasce agora.
      if (configured && birthSaved && birthDate && isBirthdayOn(birthDate, todayInSaoPaulo())) {
        await ensureBirthdays(false);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível salvar a ficha de saúde.");
    } finally { setBusy(false); }
  }

  function simulatePayment() {
    setStudents((current) => current.map((student) => student.id === currentStudent.id
      ? { ...student, paymentStatus: "pago" }
      : student));
    setRole("student");
    setView("semana");
    setNotice("Pagamento simulado na demonstração: acesso liberado. No app real, o treinador confere o Pix e marca como pago para liberar.");
  }

  // Botão + confirmação de excluir só a planilha ativa, reaproveitado em
  // Treinos do aluno e na Criação de treinos do aluno escolhido.
  function renderDeleteActivePlan() {
    if (!selectedStudent) return null;
    if (deleteActivePlanDone?.studentId === selectedStudent.id && !deleteActivePlanOpen) {
      return (
        <div className="notice success" role="status" style={{ marginTop: 14 }}>
          <p style={{ margin: 0 }}>
            Planilha ativa excluída ({deleteActivePlanDone.count} treino{deleteActivePlanDone.count === 1 ? "" : "s"}).
            O histórico de {selectedStudent.name} ficou: feitos, feedback, evolução e ranking.
          </p>
          <div className="actions" style={{ marginTop: 10 }}>
            <button className="btn blue" onClick={() => { setView("gerador"); window.scrollTo({ top: 0 }); }}>
              Criação de treinos de {selectedStudent.name}
            </button>
          </div>
        </div>
      );
    }
    if (!selectedActivePlan.count) return null;
    if (!deleteActivePlanOpen) {
      return (
        <div className="actions" style={{ marginTop: 14 }}>
          <button className="btn small danger" disabled={deleteActivePlanBusy} onClick={askDeleteActivePlan}>
            Excluir só a planilha ativa ({selectedActivePlan.count} treino{selectedActivePlan.count === 1 ? "" : "s"})
          </button>
        </div>
      );
    }
    return (
      <div className="notice error" id="excluir-planilha-ativa" role="alert" style={{ marginTop: 14 }}>
        <h3>Excluir só a planilha ativa de {selectedStudent.name}?</h3>
        <p>{activePlanDeletionConfirmation(selectedStudent.name, selectedActivePlan)}</p>
        <div className="actions" style={{ marginTop: 10 }}>
          <button className="btn danger" disabled={deleteActivePlanBusy} onClick={() => void deleteActivePlan()}>
            {deleteActivePlanBusy ? "Excluindo..." : "Confirmar, excluir só a planilha ativa"}
          </button>
          <button className="btn" disabled={deleteActivePlanBusy} onClick={() => setDeleteActivePlanOpen(false)}>
            Cancelar, não excluir
          </button>
        </div>
      </div>
    );
  }

  const navItems: { id: View; label: string }[] = role === "coach"
    ? [
        { id: "painel", label: "Painel" }, { id: "alunos", label: "Alunos" },
        { id: "evolucao", label: "Evolução" },
        { id: "gerador", label: "Criação de treinos" }, { id: "treinos", label: "Treinos do aluno" },
        { id: "pagamentos", label: "Pagamentos" },
        { id: "mensagens", label: coachUnreadMessages ? `Mensagens (${coachUnreadMessages})` : "Mensagens" },
        { id: "alertas", label: `Alertas (${alerts.length})${alerts.some((alert) => alert.isNew) ? " • novo aluno" : ""}` }, { id: "ranking", label: "Ranking" }, { id: "consultas", label: "Consultas" },
      ]
    : role === "visitor"
      ? visitorBlocked
        ? []
        : [
            { id: "painel", label: "Painel (demo)" }, { id: "alunos", label: "Alunos (demo)" },
            { id: "treinos", label: "Treinos (demo)" },
            { id: "alertas", label: "Alertas (demo)" }, { id: "ranking", label: "Ranking (demo)" }, { id: "consultas", label: "Consultas (demo)" },
          ]
      : role === "paused"
        ? [
            { id: "mensagens", label: studentUnreadMessages ? `Mensagens (${studentUnreadMessages})` : "Mensagens" },
            { id: "evolucao", label: "Minha evolução" },
            { id: "provas", label: "Minhas provas" },
            { id: "ficha", label: "Minha ficha de saúde" },
            { id: "pagamento", label: "Mensalidade" },
          ]
        : role === "student"
          ? [
          { id: "semana", label: "Minha semana" }, { id: "evolucao", label: "Evolução" },
          { id: "mensagens", label: studentUnreadMessages ? `Mensagens (${studentUnreadMessages})` : "Mensagens" },
          { id: "provas", label: "Minhas provas" },
          { id: "ficha", label: "Minha ficha de saúde" },
              { id: "ranking", label: "Ranking" }, { id: "consultas", label: "Consultas" }, { id: "pagamento", label: "Mensalidade" },
            ]
          : [
            { id: "pagamento", label: "Pagamento" },
            { id: "mensagens", label: studentUnreadMessages ? `Mensagens (${studentUnreadMessages})` : "Mensagens" },
          ];

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <Image src="/logo-yesplay.svg" alt="Logo YesPlay Runners" width={64} height={64} priority />
          <div>
            <h1>YesPlay Runners</h1>
            <p>Corra pelo que te faz bem</p>
          </div>
        </div>
        <span className="demo-badge">{configured ? "Ambiente configurado" : "Demonstração local"}</span>
      </header>

      {notice && <p className="notice success" role="status">{notice}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {provisionalPassword && (role === "student" || role === "paused") && (
        <p className="notice" role="status">
          🔑 Você entrou com uma <strong>senha provisória</strong> criada pelo treinador.
          Troque para uma senha só sua em <strong>Minha ficha de saúde → Trocar minha senha</strong>.
          <button type="button" className="btn small" style={{ marginLeft: 10 }} onClick={() => setView("ficha")}>Trocar agora</button>
        </p>
      )}

      {!role && (
        <section className="hero" aria-labelledby="titulo-login">
          <div>
            <p className="workout-day">Assessoria de corrida</p>
            <h2 id="titulo-login">Sua planilha, sua evolução, <span>seu próximo nível.</span></h2>
            <p>
              O treinador monta ciclos de 3, 4 ou 5 dias com ajuda da IA e aprovação manual.
              O aluno registra cada treino, acompanha o pace e disputa o ranking de treinos realizados.
            </p>
            {configured ? (
              <>
                <div className="actions" role="tablist" aria-label="Tipo de acesso">
                  <button type="button" className={authMode === "login" ? "btn primary small" : "btn small"} onClick={() => setAuthMode("login")}>Entrar</button>
                  <button type="button" className={authMode === "student-invite" ? "btn primary small" : "btn small"} onClick={() => setAuthMode("student-invite")}>Tenho convite de aluno</button>
                  {authMode === "visitor-invite" && (
                    <button type="button" className="btn primary small" onClick={() => setAuthMode("visitor-invite")}>Convite de professor visitante</button>
                  )}
                </div>
                {recoveryMode ? (
                  <form className="form" onSubmit={saveRecoveredPassword} style={{ marginTop: 16 }}>
                    <label>Nova senha<input type="password" required minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" /></label>
                    <button className="btn primary" disabled={busy}>{busy ? "Aguarde..." : "Salvar nova senha e entrar"}</button>
                    <button type="button" className="btn small" disabled={busy} onClick={() => { setRecoveryMode(false); setAuthMode("login"); }}>
                      Voltar para Entrar
                    </button>
                    <p className="muted">Use pelo menos 8 caracteres. Depois de salvar, o app entra e vincula o convite guardado, se houver.</p>
                  </form>
                ) : (
                <form className="form" onSubmit={authMode === "login" ? login : signup} style={{ marginTop: 16 }}>
                  {authMode !== "login" && (
                    <>
                      <label>Nome completo<input required value={signupName} onChange={(event) => setSignupName(event.target.value)} autoComplete="name" /></label>
                      <label>WhatsApp com DDI/DDD<input value={signupPhone} onChange={(event) => setSignupPhone(event.target.value)} autoComplete="tel" /></label>
                    </>
                  )}
                  {authMode !== "login" && (
                    <label>Código do convite<input required value={inviteCode} onChange={(event) => { setInviteCode(event.target.value); if (authMode === "student-invite") { if (event.target.value.trim()) keepPendingInvite(event.target.value); else { setPendingInviteCode(""); try { window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY); } catch { /* nada a limpar */ } } } }} /></label>
                  )}
                  <label>E-mail<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></label>
                  <label>{authMode === "login" && existingAccount ? "Senha antiga" : "Senha"}<input type="password" required minLength={authMode === "login" ? undefined : 8} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={authMode === "login" ? "current-password" : "new-password"} /></label>
                  <button className="btn primary" disabled={busy}>
                    {busy ? "Aguarde..." : authMode === "login" ? "Entrar" : authMode === "visitor-invite" ? "Criar conta de professor visitante" : "Criar minha conta de aluno"}
                  </button>
                  {authMode === "student-invite" && (
                    <button type="button" className="btn small" disabled={busy} onClick={() => {
                      keepPendingInvite(inviteCode);
                      setExistingAccount(true);
                      setPassword("");
                      setError("");
                      setAuthMode("login");
                      setNotice(EXISTING_ACCOUNT_NOTICE);
                    }}>
                      Já tenho conta neste e-mail
                    </button>
                  )}
                  {authMode === "login" && (
                    <button type="button" className="btn small" disabled={busy} onClick={() => void requestPasswordRecovery()}>
                      Esqueci minha senha
                    </button>
                  )}
                  <p className="muted">
                    {authMode === "student-invite"
                        ? "Use o mesmo e-mail que o treinador cadastrou. O convite vincula seu login à sua planilha. Se você já teve conta no app, toque em “Já tenho conta neste e-mail”."
                        : authMode === "visitor-invite"
                          ? "Use o mesmo e-mail do convite. O acesso de professor visitante é só para visualizar o app com alunos fictícios de demonstração, sem dados reais."
                          : pendingInviteCode
                            ? "Entre com o mesmo e-mail do convite: ao entrar, o app vincula seu login ao cadastro atual."
                            : "Treinador e alunos usam o mesmo login; o app abre a área certa pelo perfil."}
                  </p>
                </form>
                )}
              </>
            ) : (
              <>
                <p className="notice">
                  <strong>Modo demonstração:</strong> nenhum dado real é usado. Os alunos abaixo são fictícios e
                  servem para o Jefferson navegar antes de criar as contas externas.
                </p>
                <div className="actions">
                  <button className="btn primary" onClick={() => enterDemo("coach")}>Entrar como treinador (demo)</button>
                  <button className="btn blue" onClick={() => enterDemo("student")}>Entrar como aluno (demo)</button>
                  <button className="btn" onClick={() => enterDemo("blocked")}>Ver aluno bloqueado</button>
                </div>
              </>
            )}
          </div>
          <Image src="/logo-yesplay.svg" alt="Corredor da YesPlay Runners em azul e amarelo" width={520} height={520} priority />
        </section>
      )}

      {role && (
        <>
          <nav className="nav" aria-label="Navegação principal">
            {navItems.map((item) => (
              <button key={item.id} aria-current={view === item.id ? "page" : undefined} onClick={() => {
                setFeedbackSuccess("");
                setView(item.id);
                // Abrir Alertas marca os avisos de novo aluno como vistos
                // no banco; o selo "novo" continua nesta visita e some ao
                // recarregar.
                if (item.id === "alertas" && configured && alerts.some((alert) => alert.isNew)) {
                  void getSupabaseBrowserClient()?.from("coach_notifications")
                    .update({ read_at: new Date().toISOString() })
                    .eq("kind", "novo-aluno")
                    .is("read_at", null);
                }
              }}>
                {item.label}
              </button>
            ))}
            <button onClick={async () => {
              if (configured) {
                await getSupabaseBrowserClient()?.auth.signOut();
                setStudents([]); setWorkouts([]); setAlerts([]); setDraft(null);
                setMessages([]); setMessagesAvailable(null); setMyProfileId("");
                setRaces([]); setRacesAvailable(null); setRaceForm(emptyRaceForm); setEditingRaceId(null);
                setPartners([]); setPartnersAvailable(null); setPartnerForm(emptyPartnerForm); setEditingPartnerId(null); setDeletePartnerId(null); setPartnerNotice(""); setPartnerError("");
                setOpenConversationId(""); setMessageDraft("");
                setSelectedStudentId(""); setCurrentStudentId("");
              }
              setRole(null); setVisitorBlocked(false); setVisitorInvites([]); setVisitorLink(""); setNotice(""); setError("");
            }}>Sair</button>
          </nav>

          {configured && (role === "coach" || role === "student" || role === "blocked" || role === "paused") && (
            <div className="notice" role="status" style={{ marginTop: 14 }}>
              {pushState === "ativado" ? (
                <>
                  <strong>🔔 Notificações ativadas neste aparelho.</strong>{" "}
                  {role === "coach"
                    ? "Feedback de aluno, mensagem, já paguei e novo aluno avisam na tela do celular, mesmo com o app fechado."
                    : "Recado do treinador e treino atualizado avisam na tela do celular, mesmo com o app fechado."}
                  {" "}
                  <button type="button" className="btn small" disabled={pushBusy} onClick={() => void disablePush()}>
                    {pushBusy ? "Aguarde..." : "Desativar neste aparelho"}
                  </button>
                </>
              ) : pushState === "ios-instalar" ? (
                <>
                  <strong>🔔 Para receber avisos no iPhone:</strong> toque em Compartilhar no Safari,
                  escolha <strong>Adicionar à Tela de Início</strong>, abra o app pelo ícone novo e
                  toque em ativar notificações por lá. Sem o atalho, o iPhone não entrega o aviso
                  com o app fechado.
                </>
              ) : pushState === "negado" ? (
                <>
                  <strong>🔔 Notificações bloqueadas neste aparelho.</strong> Para liberar, abra as
                  configurações do navegador/app, procure Notificações para este site/app e permita.
                  Depois volte aqui e toque em ativar. Enquanto isso, os avisos continuam dentro do app.
                  {" "}
                  <button type="button" className="btn small blue" disabled={pushBusy} onClick={() => void enablePush()}>
                    Tentar ativar de novo
                  </button>
                </>
              ) : pushState === "sem-suporte" ? (
                <>
                  <strong>🔔 Este navegador não entrega avisos com o app fechado.</strong>{" "}
                  {role === "coach"
                    ? "Abra o app pelo atalho da tela inicial no celular (Android/Chrome ou iPhone pelo ícone) e ative por lá. Os avisos continuam em Alertas."
                    : "Abra o app pelo atalho da tela inicial no celular e ative por lá. Os avisos continuam dentro do app."}
                </>
              ) : (
                <>
                  <strong>🔔 Avisos na tela do celular, como WhatsApp</strong> — mesmo sem estar mexendo no app.{" "}
                  {role === "coach"
                    ? "Feedback de aluno, mensagem, já paguei e novo aluno."
                    : "Recado do treinador e treino atualizado."}
                  {" "}
                  <button type="button" className="btn primary small" disabled={pushBusy} onClick={() => void enablePush()}>
                    {pushBusy ? "Ativando..." : "🔔 Ativar notificações no celular"}
                  </button>
                </>
              )}
              {pushConfigMessage && (
                <p style={{ marginTop: 8 }}>
                  <strong>Atenção:</strong> {pushConfigMessage}
                </p>
              )}
            </div>
          )}

          {view === "painel" && role === "coach" && (
            <section className="grid" aria-labelledby="titulo-painel">
              <div className="grid cards">
                <article className="card"><p className="muted">Alunos cadastrados</p><p className="metric yellow">{students.length}</p><p className="muted">Meta inicial: 50 alunos</p></article>
                <article className="card"><p className="muted">Mensalidades pagas</p><p className="metric blue">{paidCount}</p><p className="muted">Mensalidade por aluno (padrão {formatBRL(MONTHLY_FEE)}), {billingActive ? `vence dia ${billingSettings.dueDay}` : `começa em ${billingStartLabel(billingSettings)}`}</p></article>
                <article className="card"><p className="muted">Atrasados ou bloqueados</p><p className="metric">{overdueCount}</p><p className="muted">{todayBilling.label}</p></article>
                <article className="card"><p className="muted">Alertas recentes</p><p className="metric yellow">{alerts.length}</p><p className="muted">Feedback, dor, evolução e atraso</p></article>
              </div>
              <div className="grid two">
                <article className="card">
                  <h2 id="titulo-painel">Quem precisa de atenção</h2>
                  <div className="list">
                    {alerts.slice(0, 4).map((alert) => (
                      <div className="row" key={alert.id}>
                        <div><h3>{alert.studentName}</h3><p className="muted">{alert.message}</p></div>
                        {alert.isNew && <span className="pill pago">novo</span>}
                      <span className={`pill ${alert.urgent ? "bloqueado" : "pendente"}`}>{alert.kind === "novo-aluno" ? "novo aluno" : alert.kind === "aniversario" ? "aniversário" : alert.kind}</span>
                      </div>
                    ))}
                    {!alerts.length && <p className="muted">Nenhum alerta no momento.</p>}
                  </div>
                </article>
                <article className="card">
                  <h2>Ranking de treinos realizados em {rankingMonthLabel}</h2>
                  <div className="list">
                    {ranking.slice(0, 5).map((student) => (
                      <div className="row" key={student.id}>
                        <span className="rank-number">{student.position}º</span>
                        <div style={{ flex: 1 }}><h3>{student.name}</h3></div>
                        <strong>{completedWorkoutsLabel(student.completedWorkouts)}</strong>
                      </div>
                    ))}
                  </div>
                </article>
              </div>
              <article className="card" style={{ marginTop: 16 }}>
                <h2>Professor visitante (só visualização)</h2>
                <p className="muted">
                  Convide outro professor para conhecer o app sem ver seus alunos: ele entra numa
                  demonstração com alunos fictícios, não cria nem edita nada, e você pode bloquear,
                  desbloquear ou revogar o acesso quando quiser.
                </p>
                {visitorAvailable === false ? (
                  <p className="notice error" role="alert">
                    Ainda não ativado: execute o SQL <strong>yesplay-professor-visitante.sql</strong> uma
                    vez no Supabase. Antes disso, nenhum convite de visitante é criado.
                  </p>
                ) : (
                  <>
                    <form className="form" onSubmit={createVisitorInvite}>
                      <div className="form-row">
                        <label>Nome do professor
                          <input required value={visitorForm.name} onChange={(e) => setVisitorForm({ ...visitorForm, name: e.target.value })} placeholder="Ex.: Prof. Convidado" />
                        </label>
                        <label>E-mail dele
                          <input type="email" required value={visitorForm.email} onChange={(e) => setVisitorForm({ ...visitorForm, email: e.target.value })} placeholder="professor@exemplo.com" />
                        </label>
                      </div>
                      <button className="btn primary" disabled={visitorBusy}>
                        {visitorBusy ? "Aguarde..." : "Gerar convite de professor visitante"}
                      </button>
                      <p className="muted">O link vale 14 dias e só funciona nesse e-mail. Ele cria a própria senha; você não precisa pedir senha nenhuma.</p>
                    </form>
                    {visitorLink && (
                      <p className="notice success" role="status">
                        Link do convite (envie somente para ele): <a href={visitorLink}>{visitorLink}</a>
                      </p>
                    )}
                    <div className="list" style={{ marginTop: 12 }}>
                      {visitorInvites.map((invite) => {
                        const status = visitorInviteStatus(invite, new Date().toISOString());
                        const blocked = Boolean(invite.acceptedBy && visitorAccess[invite.acceptedBy] === "blocked" && status === "aceito");
                        return (
                          <div className="row" key={invite.id}>
                            <div style={{ flex: 1 }}>
                              <h3>{invite.fullName || invite.email}</h3>
                              <p className="muted">
                                {invite.email} · {blocked ? "Bloqueado por você" : visitorInviteStatusLabel[status]}
                                {status === "pendente" ? ` · expira em ${new Date(invite.expiresAt).toLocaleDateString("pt-BR")}` : ""}
                              </p>
                              {status === "pendente" && (
                                <p className="muted">Link: <a href={visitorInviteLink(window.location.origin, invite.code)}>{visitorInviteLink(window.location.origin, invite.code)}</a></p>
                              )}
                            </div>
                            <div className="actions">
                              {status === "aceito" && !blocked && (
                                <button type="button" className="btn small danger" disabled={visitorBusy} onClick={() => void visitorAction(invite, "bloquear")}>Bloquear</button>
                              )}
                              {status === "aceito" && blocked && (
                                <button type="button" className="btn small blue" disabled={visitorBusy} onClick={() => void visitorAction(invite, "desbloquear")}>Desbloquear</button>
                              )}
                              {status !== "revogado" && (
                                <button type="button" className="btn small" disabled={visitorBusy} onClick={() => void visitorAction(invite, "revogar")}>Revogar</button>
                              )}
                              {(status === "revogado" || status === "expirado") && (
                                <button type="button" className="btn small blue" disabled={visitorBusy} onClick={() => void visitorAction(invite, "reativar")}>Reativar</button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {!visitorInvites.length && <p className="muted">Nenhum professor visitante convidado ainda.</p>}
                    </div>
                  </>
                )}
              </article>
            </section>
          )}

          {role === "visitor" && visitorBlocked && (
            <section className="card" aria-labelledby="titulo-visitante-bloqueado">
              <h2 id="titulo-visitante-bloqueado">Acesso bloqueado</h2>
              <p className="muted">
                Seu acesso de professor visitante foi bloqueado pelo treinador. Se foi engano,
                fale com ele para desbloquear.
              </p>
            </section>
          )}

          {role === "visitor" && !visitorBlocked && (
            <>
              <p className="notice" role="status">
                <strong>Professor visitante — só visualização.</strong> Tudo abaixo é demonstração com
                alunos fictícios marcados “(demo)”: nenhum aluno, treino, mensagem ou pagamento real
                aparece aqui, e nada pode ser criado ou editado.
              </p>
              {view === "painel" && (
                <section className="grid" aria-labelledby="titulo-painel-demo">
                  <div className="grid cards">
                    <article className="card"><p className="muted">Alunos cadastrados (demo)</p><p className="metric yellow">{visitorDemo.students.length}</p><p className="muted">Exemplo fictício</p></article>
                    <article className="card"><p className="muted">Mensalidades pagas (demo)</p><p className="metric blue">{visitorDemo.students.filter((student) => student.paymentStatus === "pago").length}</p><p className="muted">Exemplo fictício</p></article>
                    <article className="card"><p className="muted">Alertas recentes (demo)</p><p className="metric yellow">{visitorDemo.alerts.length}</p><p className="muted">Feedback, dor, evolução e atraso</p></article>
                  </div>
                  <div className="grid two">
                    <article className="card">
                      <h2 id="titulo-painel-demo">Quem precisa de atenção (demo)</h2>
                      <div className="list">
                        {visitorDemo.alerts.map((alert) => (
                          <div className="row" key={alert.id}>
                            <div><h3>{alert.studentName}</h3><p className="muted">{alert.message}</p></div>
                            <span className={`pill ${alert.urgent ? "bloqueado" : "pendente"}`}>{alert.kind}</span>
                          </div>
                        ))}
                      </div>
                    </article>
                    <article className="card">
                      <h2>Ranking de treinos realizados em {rankingMonthLabel} (demo)</h2>
                      <div className="list">
                        {visitorDemo.ranking.map((student) => (
                          <div className="row" key={student.id}>
                            <span className="rank-number">{student.position}º</span>
                            <div style={{ flex: 1 }}><h3>{student.name}</h3></div>
                            <strong>{completedWorkoutsLabel(student.completedWorkouts)}</strong>
                          </div>
                        ))}
                      </div>
                    </article>
                  </div>
                </section>
              )}
              {view === "alunos" && (
                <section className="card" aria-labelledby="titulo-alunos-demo">
                  <h2 id="titulo-alunos-demo">Alunos (demonstração)</h2>
                  <div className="list">
                    {visitorDemo.students.map((student) => (
                      <div className="row" key={student.id}>
                        <div style={{ flex: 1 }}>
                          <h3>{student.name}</h3>
                          <p className="muted">
                            {student.level} · {student.frequency} dias/semana · objetivo: {student.goal} ·
                            adesão {adherence(student)}% · mensalidade {paymentLabel[student.paymentStatus].toLowerCase()} (demo)
                          </p>
                        </div>
                        <span className={`pill ${student.paymentStatus}`}>{paymentLabel[student.paymentStatus]}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {view === "treinos" && (
                <section className="card" aria-labelledby="titulo-treinos-demo">
                  <h2 id="titulo-treinos-demo">Treinos da semana (demonstração)</h2>
                  <div className="list">
                    {visitorDemo.workouts.map((workout) => (
                      <div className="row" key={workout.id}>
                        <div style={{ flex: 1 }}>
                          <h3>{visitorDemo.students.find((student) => student.id === workout.studentId)?.name} — {workout.title}</h3>
                          <p className="muted">{workoutDayLabel(workout)} · {formatWorkoutKmBR(workoutTotalKm(workout))}</p>
                          <WorkoutDescription description={workout.description} />
                        </div>
                        <span className={`pill ${workout.status}`}>{statusLabel[workout.status]}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {view === "alertas" && (
                <section className="card" aria-labelledby="titulo-alertas-demo">
                  <h2 id="titulo-alertas-demo">Alertas (demonstração)</h2>
                  <div className="list">
                    {visitorDemo.alerts.map((alert) => (
                      <div className="row" key={alert.id}>
                        <div><h3>{alert.studentName}</h3><p className="muted">{alert.message}</p><p className="muted">{alert.when}</p></div>
                        <span className={`pill ${alert.urgent ? "bloqueado" : "pendente"}`}>{alert.kind}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
          {view === "ranking" && (
                <section className="card" aria-labelledby="titulo-ranking-demo">
                  <h2 id="titulo-ranking-demo">Ranking YesPlay Runners (demonstração)</h2>
                  <p className="muted">Todos juntos, por treinos realizados em {rankingMonthLabel}. O ranking zera todo mês. Feito e adaptado contam igual: quem adaptou não deixou de treinar. Sequência desempata.</p>
                  <div className="list">
                    {visitorDemo.ranking.map((student) => (
                      <div className="row" key={student.id}>
                        <span className="rank-number">{student.position}º</span>
                        <div style={{ flex: 1 }}><h3>{student.name}</h3></div>
                        <strong>{completedWorkoutsLabel(student.completedWorkouts)}</strong>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {view === "alunos" && role === "coach" && (
            <section className="grid two" aria-labelledby="titulo-alunos">
              <article className="card">
                <h2 id="titulo-alunos">{editingId ? "Editar aluno" : "Cadastrar aluno"}</h2>
                {birthdaySetupMessage && (
                  <p className="notice" role="status"><strong>Aniversário ainda não ativado.</strong> {birthdaySetupMessage}</p>
                )}
                <form className="form" onSubmit={saveStudent}>
                  <label>Nome<input id="aluno-nome" required value={studentForm.name} onChange={(e) => setStudentForm({ ...studentForm, name: e.target.value })} /></label>
                  <div className="form-row">
                    <label>E-mail<input type="email" required value={studentForm.email} onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })} /></label>
                    <label>WhatsApp com DDI/DDD<input inputMode="tel" placeholder="5551999999999" value={studentForm.phone} onChange={(e) => setStudentForm({ ...studentForm, phone: e.target.value })} /></label>
                    <label>CPF para cobrança Pix<input inputMode="numeric" placeholder="Somente números" value={studentForm.cpf} onChange={(e) => setStudentForm({ ...studentForm, cpf: e.target.value })} /></label>
                    <label>Mensalidade (R$)<input inputMode="decimal" placeholder="85" value={studentForm.monthlyFee} onChange={(e) => setStudentForm({ ...studentForm, monthlyFee: e.target.value })} /></label>
                  </div>
                  <div className="form-row">
                    <label>Frequência
                      <select value={studentForm.frequency} onChange={(e) => setStudentForm({ ...studentForm, frequency: Number(e.target.value) as Frequency })}>
                        <option value={3}>3 dias</option><option value={4}>4 dias</option><option value={5}>5 dias</option>
                      </select>
                    </label>
                    <label>Nível
                      <select value={studentForm.level} onChange={(e) => setStudentForm({ ...studentForm, level: e.target.value as Student["level"] })}>
                        <option>iniciante</option><option>intermediário</option><option>avançado</option>
                      </select>
                    </label>
                  </div>
                  <label>Objetivo<input required placeholder="Ex.: baixar o pace nos 10 km" value={studentForm.goal} onChange={(e) => setStudentForm({ ...studentForm, goal: e.target.value })} /></label>
                  <fieldset className="form" style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend><strong>Zonas de pace individualizadas</strong></legend>
                    <p className="muted">
                      Digite só a Z5 (o pace mais lento dela, ex.: 4&apos;30, ou a faixa 4&apos;30–4&apos;10)
                      e toque no botão: Z1 a Z4 calculam sozinhas. Depois dá para ajustar qualquer zona na mão.
                    </p>
                    <div className="form-row">
                      {(["z1", "z2", "z3", "z4", "z5"] as const).map((zone) => (
                        <label key={zone}>{zone.toUpperCase()}<input required value={studentForm[zone]} onChange={(e) => setStudentForm({ ...studentForm, [zone]: e.target.value })} /></label>
                      ))}
                    </div>
                    <div className="actions">
                      <button type="button" className="btn small" onClick={calculateZones}>Calcular zonas pela Z5</button>
                    </div>
                    {zoneCalcMessage && (
                      <div className={zoneCalcMessage.ok ? "notice" : "notice error"} role="status">
                        <p>{zoneCalcMessage.text}</p>
                        {zoneCalcMessage.ok && (
                          <div className="list" style={{ marginTop: 10 }}>
                            {(["z1", "z2", "z3", "z4", "z5"] as const).map((zone) => (
                              <div className="row" key={zone}>
                                <span>{zone.toUpperCase()}</span>
                                <span>{studentForm[zone]}/km{speedLabelForPace(studentForm[zone]) ? ` · ${speedLabelForPace(studentForm[zone])}` : ""}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </fieldset>
                  <HealthFields form={studentForm} onChange={(form) => setStudentForm({ ...studentForm, ...form })} />
                  <button className="btn primary">{editingId ? "Salvar alterações" : "Cadastrar aluno"}</button>
                  {editingId && <button type="button" className="btn" onClick={() => setEditingId(null)}>Cancelar edição</button>}
                </form>
                <hr style={{ borderColor: "var(--border)", margin: "22px 0" }} />
                <h3>Importar os 50 alunos por CSV</h3>
                <p className="muted">
                  Baixe o modelo, preencha uma linha por aluno e importe. O app confere e-mail,
                  WhatsApp e frequência antes de gravar{configured ? " no Supabase e gerar convites" : " na demonstração"}.
                </p>
                <div className="actions">
                  <a className="btn small" href="/modelo-importacao-alunos.csv" download>Baixar modelo CSV</a>
                </div>
                <div className="form" style={{ marginTop: 14 }}>
                  <label>Arquivo CSV dos alunos
                    <input type="file" accept=".csv,text/csv" onChange={(event) => handleCsvFile(event.target.files?.[0])} />
                  </label>
                </div>
                {csvPreview && (
                  <div className="notice" style={{ marginTop: 14 }}>
                    <strong>Prévia:</strong> {csvPreview.students.length} aluno(s) válido(s).
                    {csvPreview.errors.length > 0 && <p>{csvPreview.errors.join(" ")}</p>}
                    <div className="list" style={{ marginTop: 10 }}>
                      {csvPreview.students.slice(0, 8).map((student) => (
                        <div className="row" key={student.email}>
                          <span>{student.name}</span><span>{student.frequency} dias · {student.email}</span>
                        </div>
                      ))}
                      {csvPreview.students.length > 8 && <p className="muted">E mais {csvPreview.students.length - 8} aluno(s).</p>}
                    </div>
                    <div className="actions">
                      <button className="btn primary small" disabled={busy || !csvPreview.students.length} onClick={importCsvStudents}>
                        {busy ? "Importando..." : "Confirmar importação"}
                      </button>
                      <button className="btn small" onClick={() => setCsvPreview(null)}>Cancelar</button>
                    </div>
                  </div>
                )}
              </article>
              <article className="card">
                <h2>Alunos</h2>
                {deleteTarget && (
                  <div className="notice error" id="excluir-aluno" role="alert" style={{ marginBottom: 14 }}>
                    <h3>Excluir {deleteTarget.name} para sempre?</h3>
                    <p>
                      Apaga o cadastro, a ficha de saúde, os treinos e ciclos, o feedback,
                      as mensagens, as provas, os pagamentos, os convites e os alertas
                      desse aluno. <strong>Não tem volta.</strong> Ele perde o acesso ao app
                      e só volta com um convite novo.
                    </p>
                    <label className="form">Digite a senha para confirmar
                      <input
                        id="excluir-aluno-senha"
                        type="password"
                        placeholder="Senha de confirmação"
                        value={deleteConfirmPassword}
                        onChange={(e) => setDeleteConfirmPassword(e.target.value)}
                        autoComplete="off"
                      />
                    </label>
                    <div className="actions" style={{ marginTop: 10 }}>
                      <button
                        className="btn danger"
                        disabled={deleteBusy || !deletePasswordMatches(deleteConfirmPassword)}
                        onClick={() => void deleteStudent()}
                      >
                        {deleteBusy ? "Excluindo..." : "Excluir para sempre"}
                      </button>
                      <button className="btn" disabled={deleteBusy} onClick={() => { setDeleteTarget(null); setDeleteConfirmPassword(""); }}>
                        Cancelar, não excluir
                      </button>
                    </div>
                  </div>
                )}
                <p className="notice" role="status">
                  {whatsappAutoConfigured
                    ? <>WhatsApp automático: <strong>conectado</strong> — os avisos de vencimento e de atraso saem pelo WhatsApp oficial do aluno.</>
                    : <>WhatsApp automático: <strong>ainda não conectado</strong> — os avisos saem pelo app (Mensagens do aluno e notificação no celular, quando ativada).</>}
                </p>
                {configured && billingNoticesAvailable === false && (
                  <p className="notice" role="status">
                    <strong>Avisos automáticos ainda não ativados no banco.</strong> Execute uma vez o SQL
                    {" "}<code>yesplay-avisos-mensalidade.sql</code> no editor SQL do Supabase e confirme o Success.
                    Até lá, nenhum aviso automático sai.
                  </p>
                )}
                {!!billingNotices.length && (
                  <div style={{ marginBottom: 14 }}>
                    <h3>Avisos de mensalidade enviados neste ciclo</h3>
                    <div className="list">
                      {billingNotices.map((notice) => (
                        <div className="row" key={notice.id}>
                          <div>
                            <h4>{students.find((student) => student.id === notice.studentId)?.name || "Aluno"}</h4>
                            <p className="muted">
                              {billingNoticeLabel(notice.kind, notice.channel)}
                              {notice.status === "enviado" && notice.sentAt
                                ? ` · ${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(notice.sentAt))}`
                                : notice.status === "falhou"
                                  ? " · falhou"
                                  : " · enviando"}
                              {notice.error ? ` · ${notice.error}` : ""}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <label className="form">Pesquisar aluno pelo nome
                  <input type="search" placeholder="Digite o nome do aluno" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
                </label>
                <div className="list" style={{ marginTop: 14 }}>
                  {filteredStudents.map((student) => (
                    <div className="row" key={student.id}>
                      <div>
                        <h3>{student.name}</h3>
                        <p className="muted">{student.frequency} dias/semana · {student.level} · {student.goal}</p>
                        <p className="muted">Adesão: {adherence(student)}% · sequência de {student.streak} treinos · mensalidade {formatBRL(studentFee(student))}{student.manualBlock ? " · bloqueado manualmente" : ""}{isStudentPaused(student) ? " · pausado (histórico guardado, sem mensalidade)" : ""}</p>
                        <p className="muted">{student.profileId ? "Já entrou no app" : inviteLinks[student.email] ? "Convite pronto para enviar" : "Sem convite válido"} · {(student.phone || "").replace(/\D/g, "").length >= 12 ? "WhatsApp cadastrado" : "falta WhatsApp"}</p>
                        {(() => {
                          const target = nextTargetRace(racesForStudent(races, student.id));
                          return target ? (
                            <p className="muted">🎯 {raceTargetLabel(target)}{target.goalTime ? ` · tempo alvo ${target.goalTime}` : ""}</p>
                          ) : null;
                        })()}
                        {student.birthDate && birthdayLabel(student.birthDate, todayInSaoPaulo()) && (
                          <p className="muted">{birthdayLabel(student.birthDate, todayInSaoPaulo())}</p>
                        )}
                        {healthSummary(student) && <p className="muted">Ficha de saúde: {healthSummary(student)}</p>}
                        {student.injuryHistory && <p className="muted">⚠️ Lesão: {student.injuryHistory}</p>}
                        {student.healthConditions && <p className="muted">⚠️ Saúde: {student.healthConditions}</p>}
                      </div>
                      <div className="actions">
                        <span className={`pill ${student.manualBlock ? "bloqueado" : billingActive ? student.paymentStatus : "pendente"}`}>{paymentPillLabel(student, billingSettings, billingActive)}</span>
                        <button className="btn small" onClick={() => editStudent(student)}>Editar</button>
                        <button className={`btn small ${student.manualBlock ? "blue" : "danger"}`} disabled={busy} onClick={() => toggleManualBlock(student)}>{student.manualBlock ? "Desbloquear" : "Bloquear"}</button>
                        <button className={`btn small ${isStudentPaused(student) ? "primary" : ""}`} disabled={busy} onClick={() => void togglePause(student)}>{isStudentPaused(student) ? "Reativar aluno" : "Pausar aluno"}</button>
                        <button className="btn small" disabled={busy} onClick={() => createInvite(student)}>Gerar convite</button>
                        <button className="btn small blue" disabled={accountBusy} onClick={() => { setAccountNotice(null); setAccountForm(accountForm?.studentId === student.id ? null : { studentId: student.id, password: suggestProvisionalPassword(), show: true }); }}>
                          {student.profileId ? "Resetar senha do aluno" : "Criar conta com senha provisória"}
                        </button>
                        {inviteLinks[student.email] && (student.phone || "").replace(/\D/g, "").length >= 12 && (
                          <a className="btn small blue" href={inviteWhatsAppLink(student, inviteLinks[student.email], billingSettings)} target="_blank" rel="noreferrer">Enviar convite no WhatsApp</a>
                        )}
                        {!isStudentPaused(student) && (
                          <button className="btn small blue" onClick={() => { setSelectedStudentId(student.id); setView("gerador"); }}>Criação de treinos</button>
                        )}
                        <button className="btn small" onClick={() => { setSelectedStudentId(student.id); setEditingWorkoutId(null); setView("treinos"); window.scrollTo({ top: 0 }); }}>Ver/editar treinos</button>
                        <button className="btn small primary" onClick={() => { setSelectedStudentId(student.id); setView("evolucao"); window.scrollTo({ top: 0 }); }}>📈 Evolução</button>
                        <button className="btn small" onClick={() => openConversation(student.id)}>
                          Mensagem{countUnread(messages, "student", student.id) ? ` (${countUnread(messages, "student", student.id)})` : ""}
                        </button>
                        <button className="btn small danger" disabled={deleteBusy} onClick={() => askDeleteStudent(student)}>Excluir aluno</button>
                        {inviteLinks[student.email] && (
                          <span className="muted" style={{ flexBasis: "100%", overflowWrap: "anywhere" }}>
                            Convite: <a href={inviteLinks[student.email]}>{inviteLinks[student.email]}</a>
                          </span>
                        )}
                        {accountForm?.studentId === student.id && (
                          <div className="form" style={{ flexBasis: "100%" }}>
                            <p className="muted" style={{ margin: 0 }}>
                              Outra opção além do convite: você cria a conta de {student.name} com uma senha provisória
                              e passa para ele. Ele entra com o e-mail {student.email} e essa senha, e troca depois
                              em Minha ficha de saúde. A senha não é enviada automaticamente.
                            </p>
                            <label>Senha provisória (mínimo 8 caracteres)
                              <input
                                type={accountForm.show ? "text" : "password"}
                                value={accountForm.password}
                                autoComplete="off"
                                onChange={(e) => setAccountForm({ ...accountForm, password: e.target.value })}
                              />
                            </label>
                            <div className="actions">
                              <button type="button" className="btn small" onClick={() => setAccountForm({ ...accountForm, show: !accountForm.show })}>{accountForm.show ? "Ocultar" : "Mostrar"}</button>
                              <button type="button" className="btn small" onClick={() => setAccountForm({ ...accountForm, password: suggestProvisionalPassword(), show: true })}>Gerar outra sugestão</button>
                              <button type="button" className="btn small primary" disabled={accountBusy} onClick={() => void saveStudentAccount(student)}>
                                {accountBusy ? "Salvando..." : student.profileId ? "Resetar com esta senha" : "Criar conta com esta senha"}
                              </button>
                              <button type="button" className="btn small" disabled={accountBusy} onClick={() => setAccountForm(null)}>Cancelar</button>
                            </div>
                          </div>
                        )}
                        {accountNotice?.studentId === student.id && (
                          <p className={accountNotice.ok ? "notice success" : "notice error"} role="status" style={{ flexBasis: "100%" }}>{accountNotice.text}</p>
                        )}
                      </div>
                    </div>
                  ))}
                  {!students.length && <p className="muted">Nenhum aluno cadastrado ainda.</p>}
                  {!!students.length && !filteredStudents.length && <p className="muted">Nenhum aluno encontrado com esse nome.</p>}
                </div>
              </article>
            </section>
          )}


          {view === "evolucao" && role === "coach" && (
            <section className="grid" aria-labelledby="titulo-evolucao-treinador">
              <article className="card">
                <h2 id="titulo-evolucao-treinador">📈 Evolução dos alunos</h2>
                <p className="muted">
                  Pace médio e distância a partir dos feedbacks que o aluno registrou
                  (manual ou importado do relógio). Escolha o aluno e alterne entre
                  <strong> Por treino</strong>, <strong>Semana</strong> e <strong>Mês</strong> no gráfico.
                </p>
                {students.length ? (
                  <label className="form">Aluno
                    <select value={selectedStudent?.id || ""} onChange={(e) => setSelectedStudentId(e.target.value)}>
                      {students.map((student) => (
                        <option key={student.id} value={student.id}>{student.name}</option>
                      ))}
                    </select>
                  </label>
                ) : <p className="muted">Nenhum aluno cadastrado ainda. Cadastre em Alunos para ver a evolução aqui.</p>}
              </article>
              {selectedStudent && <EvolutionCharts student={selectedStudent} workouts={workouts} />}
            </section>
          )}

          {view === "gerador" && role === "coach" && selectedStudent && (
            <section className="grid" aria-labelledby="titulo-gerador">
              <article className="card">
                <h2 id="titulo-gerador">Criação de treinos com aprovação do treinador</h2>
                <p className="muted">
                  A IA ou o gerador por regras cria somente um rascunho a partir do modelo de {selectedStudent.frequency} dias,
                  das zonas e do feedback recente. Nada é publicado sem você revisar e aprovar.
                </p>
                {(selectedStudent.injuryHistory || selectedStudent.healthConditions) && (
                  <p className="notice error" role="alert">
                    ⚠️ Ficha de saúde de {selectedStudent.name}:
                    {selectedStudent.injuryHistory ? ` lesão — ${selectedStudent.injuryHistory}.` : ""}
                    {selectedStudent.healthConditions ? ` saúde — ${selectedStudent.healthConditions}.` : ""}
                    {" "}Considere isso ao montar e revisar o ciclo.
                  </p>
                )}
                <div className="form">
                  <label>Aluno
                    <select value={selectedStudent.id} onChange={(e) => { setSelectedStudentId(e.target.value); setDraft(null); setCurrentKmTouched(false); setCurrentKmText(""); setNeverRan(false); setDeleteActivePlanOpen(false); setDeleteActivePlanDone(null); }}>
                      {creationStudents.map((student) => <option key={student.id} value={student.id}>{student.name} — {student.frequency} dias</option>)}
                    </select>
                    {isStudentPaused(selectedStudent) && (
                      <p className="notice" role="status">
                        {selectedStudent.name} está pausado e fica fora da Criação de treinos.
                        Reative em Alunos para montar treino novo; o histórico dele continua guardado.
                      </p>
                    )}
                  </label>
                  {selectedActivePlan.count > 0 && !deleteActivePlanOpen && (
                    <p className="muted" style={{ margin: 0 }}>
                      {selectedStudent.name} já tem planilha ativa: {selectedActivePlan.count} treino{selectedActivePlan.count === 1 ? "" : "s"} de
                      hoje em diante sem feedback ({selectedActivePlan.rangeLabel}). Para pôr outra no lugar,
                      exclua só a ativa — feitos, feedback, evolução e ranking ficam.
                    </p>
                  )}
                  {!!coachAvulsas.length && (
                  <div style={{ marginTop: 14 }}>
                    <h3>🏁 Corridas avulsas (provas e fora da planilha)</h3>
                    <p className="muted">Não contam no ranking. Feedback que o aluno postou na corrida:</p>
                    <div className="list">
                      {coachAvulsas.map((activity) => (
                        <div className="row" key={`${activity.source}-${activity.id}`}>
                          <div>
                            <h3>{activity.source === "strava" ? "🏃 Strava" : activity.source === "polar" ? "❤️ Polar" : "⌚ Garmin"} · {activity.localDate.slice(8, 10)}/{activity.localDate.slice(5, 7)} · {String(activity.distanceKm).replace(".", ",")} km</h3>
                            {activity.avgHeartRate ? <p className="muted">FC média {Math.round(activity.avgHeartRate)} bpm</p> : null}
                            <p className="muted"><strong>{avulsaFeedbackLabel(activity)}</strong></p>
                            {renderCoachCommentBlock({ kind: "activity", source: activity.source, activityId: activity.id })}
                            <div className="actions" style={{ marginTop: 8 }}>
                              {renderCoachCommentButton({ kind: "activity", source: activity.source, activityId: activity.id }, selectedStudent.id)}
                            </div>
                            {renderCoachCommentForm({ kind: "activity", source: activity.source, activityId: activity.id })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {renderDeleteActivePlan()}
                  {selectedMonthAnalysis && (
                    <div className="notice" role="status">
                      <strong>Como foi o último mês de {selectedStudent.name}</strong>
                      {selectedMonthAnalysis.sufficient ? (
                        <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                          <li>{selectedMonthAnalysis.current.done} de {selectedMonthAnalysis.current.dueTotal} treinos feitos
                            {selectedMonthAnalysis.current.adapted ? ` (+${selectedMonthAnalysis.current.adapted} adaptados)` : ""}
                            {selectedMonthAnalysis.current.adherencePercent !== null ? ` · adesão de ${selectedMonthAnalysis.current.adherencePercent}%` : ""}</li>
                          <li>{formatKmBR(selectedMonthAnalysis.current.totalKm)} km no mês · média de {formatKmBR(selectedMonthAnalysis.current.weeklyKm)} km/semana
                            {selectedMonthAnalysis.current.biggestKm ? ` · maior treino de ${formatKmBR(selectedMonthAnalysis.current.biggestKm)} km` : ""}</li>
                          {selectedMonthAnalysis.current.avgPaceSeconds && (
                            <li>Pace médio {formatPace(selectedMonthAnalysis.current.avgPaceSeconds)}
                              {selectedMonthAnalysis.paceTrend ? ` · ${selectedMonthAnalysis.paceTrend} vs mês anterior` : ""}</li>
                          )}
                          {selectedMonthAnalysis.volumeTrend && (
                            <li>Volume {selectedMonthAnalysis.volumeTrend} vs mês anterior
                              {selectedMonthAnalysis.volumeDeltaPercent !== null ? ` (${selectedMonthAnalysis.volumeDeltaPercent > 0 ? "+" : ""}${selectedMonthAnalysis.volumeDeltaPercent}%)` : ""}</li>
                          )}
                        </ul>
                      ) : (
                        <p style={{ margin: "8px 0 0" }}>{selectedMonthAnalysis.summaryLine}</p>
                      )}
                      <p className="muted" style={{ margin: "8px 0 0" }}>
                        A nova preparação é montada em cima dessa média, subindo aos poucos.
                      </p>
                    </div>
                  )}
                  <div className="notice" role="status">
                    <strong>O que alimenta a criação</strong>
                    <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                      <li>✅ Frequência: {selectedStudent.frequency} dias/semana</li>
                      <li>✅ Nível: {selectedCreationLevel}{selectedCreationLevel !== selectedStudent.level ? ` (cadastro: ${selectedStudent.level})` : ""} — trocável abaixo</li>
                      <li>{selectedStudent.goal?.trim() || goalInput.goalKm || selectedTargetRace ? "✅" : "⚠️"} Objetivo/meta: {selectedStudent.goal?.trim() || "não preenchido"}{goalInput.goalKm ? ` · meta de ${formatDistanceKm(goalInput.goalKm)} km` : ""}{selectedTargetRace ? ` · prova alvo ${selectedTargetRace.name}` : ""}</li>
                      <li>{currentKmValue !== null ? "✅" : "⚠️"} Hoje corre até: {neverRan || currentKmValue === 0 ? "nunca correu — começa corre/caminha em minutos/metros" : currentKmValue ? `${formatKmBR(currentKmValue)} km (longo inicial nasce nesse patamar ou abaixo)` : selectedCreationLevel === "iniciante" ? "não informado — iniciante começa conservador, longo de 3 km" : "não informado — preencha abaixo se souber"}</li>
                      <li>{selectedStudent.zones?.Z5?.pace && !["—", "-"].includes(selectedStudent.zones.Z5.pace.trim()) ? "✅" : "⚠️"} Zonas de pace (Z5): {selectedStudent.zones?.Z5?.pace && !["—", "-"].includes(selectedStudent.zones.Z5.pace.trim()) ? selectedStudent.zones.Z5.pace : "faltando — sem zonas, o treino sai só com a zona, sem pace inventado"}{selectedCreationLevel === "avançado" && goalInput.goalKm && goalInput.goalKm <= 10 && !(selectedStudent.zones?.Z5?.pace && !["—", "-"].includes(selectedStudent.zones.Z5.pace.trim())) ? " — para prova curta rápida, cadastre a Z5 dele para prescrever o pace" : ""}</li>
                      {selectedZoneAdjustment && (
                        <li>{selectedZoneAdjustment.changed ? "🔄" : "✅"} {selectedZoneAdjustment.label}</li>
                      )}
                      <li>{selectedStudent.injuryHistory || selectedStudent.healthConditions || selectedStudent.weightKg || selectedStudent.heightCm || selectedStudent.bodyFatPercent ? "✅" : "⚠️"} Ficha de saúde: {selectedStudent.injuryHistory || selectedStudent.healthConditions ? "com lesão/saúde registrada (aviso acima)" : selectedStudent.weightKg || selectedStudent.heightCm || selectedStudent.bodyFatPercent ? "preenchida" : "vazia — o aluno preenche em Minha ficha de saúde"}</li>
                      <li>✅ Foco: {GOAL_FOCUS_LABEL[goalFocus]}{goalFocus === "distancia" ? " — progressão do longo e do volume, treino forte controlado, sem se preocupar com o pace" : " — treino de qualidade nas zonas"}</li>
                      <li>{selectedMonthAnalysis?.sufficient ? "✅" : "⚠️"} Feedback do último mês: {selectedMonthAnalysis?.sufficient ? `média de ${formatKmBR(selectedMonthAnalysis.current.weeklyKm)} km/semana` : "ainda sem feedback suficiente — a base é o volume planejado ou o padrão do nível, sem evolução inventada"}</li>
                    </ul>
                    <div className="actions" style={{ marginTop: 8 }}>
                      <button type="button" className="btn small" onClick={() => editStudent(selectedStudent)}>
                        Editar aluno (nível, zonas, objetivo)
                      </button>
                    </div>
                  </div>
                  <div>
                    <p style={{ margin: "0 0 8px" }}><strong>Nível do aluno</strong> <span className="muted">(vem do cadastro; trocar aqui não apaga o cadastro)</span></p>
                    <div className="actions" role="group" aria-label="Nível do aluno">
                      {(["iniciante", "intermediário", "avançado"] as const).map((level) => (
                        <button key={level} type="button"
                          className={`btn small${selectedCreationLevel === level ? " primary" : ""}`}
                          aria-pressed={selectedCreationLevel === level}
                          onClick={() => setCreationLevel({ studentId: selectedStudent.id, level })}>
                          {level === "iniciante" ? "Iniciante" : level === "intermediário" ? "Intermediário" : "Avançado"}
                        </button>
                      ))}
                    </div>
                    <p className="muted" style={{ margin: "8px 0 0" }}>
                      {selectedCreationLevel === "iniciante"
                        ? "Iniciante: base baixa, longo curto começando no que ele já corre hoje, forte mais curto e leve, podendo alternar trote e caminhada."
                        : selectedCreationLevel === "intermediário"
                          ? "Intermediário: meio-termo de volume, longo e intensidade entre iniciante e avançado."
                          : "Avançado: mantém o método das suas planilhas, com longo e volume maiores."}
                    </p>
                  </div>
                  <div>
                    <p style={{ margin: "0 0 8px" }}><strong>Foco</strong></p>
                    <div className="actions" role="group" aria-label="Foco da preparação">
                      {(["distancia", "pace"] as const).map((focus) => (
                        <button key={focus} type="button"
                          className={`btn small${goalFocus === focus ? " primary" : ""}`}
                          aria-pressed={goalFocus === focus}
                          onClick={() => setGoalFocus(focus)}>
                          {GOAL_FOCUS_LABEL[focus]}
                        </button>
                      ))}
                    </div>
                    <p className="muted" style={{ margin: "8px 0 0" }}>
                      {goalFocus === "distancia"
                        ? "Para quem quer só correr e evoluir nas distâncias: o longo e o volume sobem aos poucos, o treino forte fica controlado em Z2/Z3 e o pace é o que o aluno já corre."
                        : "Para quem quer baixar o tempo: treino de qualidade nas zonas, como no método de sempre."}
                    </p>
                  </div>
                  <label>Descreva como você quer esse treino
                    <textarea rows={3} value={creationRequestText}
                      placeholder="Ex.: crie novo treino para 30 dias tirando base na última planilha, só melhorando conforme a evolução que ele teve"
                      onChange={(e) => setCreationRequestText(e.target.value)} />
                  </label>
                  {hasCreationRequest && (
                    <div className={`notice${creationRequest.recognized ? " success" : " error"}`} role="status">
                      <strong>{creationRequest.understoodLabel}</strong>
                      {creationRequest.durationDays && (
                        <> Planilha de {formatRaceDate(goalStartDate || todayISO)} a {formatRaceDate(requestEndDate)}
                        {goalEndDate.trim() && goalEndDate !== requestEndDate
                          ? <> — a duração do pedido manda e troca a data de fim que estava preenchida ({formatRaceDate(goalEndDate)}).</>
                          : "."}</>
                      )}
                      {creationRequest.useLastPlan && (
                        selectedLastPlan
                          ? <> Última planilha encontrada: {formatKmBR(selectedLastPlan.weeklyKm)} km/semana planejados,
                            maior treino de {formatKmBR(selectedLastPlan.biggestKm)} km ({selectedLastPlan.structureLabel}).</>
                          : <> ⚠️ Ainda não há planilha publicada deste aluno para usar como base; a base será a média do último mês/modelo.</>
                      )}
                      {creationRequest.useLastPlan && selectedLastPlan && (
                        <> O que foi feito nela: {formatKmBR(selectedLastPlan.doneKm)} km feitos
                        {selectedLastPlan.adherencePercent !== null ? `, adesão de ${selectedLastPlan.adherencePercent}%` : ""}.</>
                      )}
                      {creationRequest.useEvolution && selectedMonthAnalysis?.sufficient && (
                        <> Último mês: {formatKmBR(selectedMonthAnalysis.current.totalKm)} km feitos
                        {selectedMonthAnalysis.current.adherencePercent !== null ? `, adesão de ${selectedMonthAnalysis.current.adherencePercent}%` : ""}.</>
                      )}
                      {(creationRequest.adjustZones || creationRequest.useEvolution) &&
                        !creationRequest.noPreviousBase && selectedZoneAdjustment && (
                        selectedZoneAdjustment.changed
                          ? <> Zonas do mês anterior → zonas novas deste ciclo: {["Z1", "Z2", "Z3", "Z4", "Z5"].map((key) =>
                              `${key} ${selectedStudent.zones[key as keyof typeof selectedStudent.zones].pace} → ${selectedZoneAdjustment.zones[key as keyof typeof selectedZoneAdjustment.zones].pace}`,
                            ).join("; ")} (gravam no cadastro só ao publicar).</>
                          : <> {selectedZoneAdjustment.label}</>
                      )}
                      {creationRequest.easyMinKm && selectedCreationLevel === "iniciante" &&
                        creationRequest.easyMinKm > 5 && (
                        <> ⚠️ Leve com mínimo de {formatKmBR(creationRequest.easyMinKm)} km pedido, mas o teto
                        de segurança de iniciante segura o leve em até 5 km neste rascunho.</>
                      )}
                      {goalKmText.trim() && (
                        <> Meta de {goalKmText.trim()} km escolhida abaixo manda no teto e na direção, junto da evolução.</>
                      )}
                      {creationRequest.hasUnrecognizedPart && (
                        <> ⚠️ Parte do texto não é aplicada automaticamente: são reconhecidos duração, base ou sem
                        base anterior, foco, dias da semana com tipo, leve mínimo em km, zonas e evolução. O restante fica registrado no
                        resumo do rascunho para você conferir e editar.</>
                      )}
                      {!creationRequest.recognized && (
                        <> Ajuste a descrição ou apague o campo para gerar como antes.</>
                      )}
                    </div>
                  )}
                  <div>
                    <p style={{ margin: "0 0 8px" }}><strong>Meta do aluno</strong></p>
                    <div className="actions" role="group" aria-label="Atalhos de meta">
                      {GOAL_SHORTCUTS_KM.map((goal) => (
                        <button key={goal} type="button"
                          className={`btn small${goalInput.goalKm === goal ? " primary" : ""}`}
                          aria-pressed={goalInput.goalKm === goal}
                          onClick={() => setGoalKmText(String(goal))}>
                          {goal} km
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="form-row">
                    <label>Meta (km)
                      <input inputMode="decimal" placeholder="Ex.: 21 ou 21,1" value={goalKmText}
                        onChange={(e) => setGoalKmText(e.target.value)} />
                    </label>
                    <label>Preparação (meses)
                      <input type="number" min={1} max={12} inputMode="numeric" placeholder="Ex.: 3" value={goalMonthsText}
                        disabled={!!goalDateText || hasPlanEnd}
                        onChange={(e) => setGoalMonthsText(e.target.value)} />
                    </label>
                    <label>Data da meta (mês/ano)
                      <input type="month" value={goalDateText}
                        onChange={(e) => setGoalDateText(e.target.value)} />
                    </label>
                    <label>Data de início da planilha
                      <input type="date" value={goalStartDate}
                        onChange={(e) => setGoalStartDate(e.target.value)} />
                    </label>
                    <label>Data de fim da planilha (opcional)
                      <input type="date" value={effectiveGoalEndDate} disabled={Boolean(requestEndDate)}
                        onChange={(e) => setGoalEndDate(e.target.value)} />
                      {requestEndDate && <span className="muted">Calculada pela duração do seu pedido ({creationRequest.durationDays} dias).</span>}
                    </label>
                    <label>Hoje corre até (km)
                      <input inputMode="decimal" placeholder="Ex.: 3 (0 = nunca correu)" value={currentKmText}
                        onChange={(e) => { setCurrentKmTouched(true); setCurrentKmText(e.target.value); if (e.target.value.trim() !== "0") setNeverRan(false); }} />
                    </label>
                  </div>
                  <div className="actions">
                    <button type="button"
                      className={`btn small${neverRan ? " primary" : ""}`}
                      aria-pressed={neverRan}
                      onClick={() => {
                        const next = !neverRan;
                        setNeverRan(next);
                        setCurrentKmTouched(true);
                        setCurrentKmText(next ? "0" : "");
                        if (next) setCreationLevel({ studentId: selectedStudent.id, level: "iniciante" });
                      }}>
                      Nunca correu (corre e caminha)
                    </button>
                    {neverRan && <span className="muted">Começa em minutos/metros alternando trote e caminhada, subindo até o trote contínuo.</span>}
                  </div>
                  {hasPlanEnd ? (
                    planPeriod.error ? (
                      <p className="notice error" role="alert">{planPeriod.error}</p>
                    ) : (
                      <p className="muted">
                        A <strong>data de fim manda no período</strong>: planilha de{" "}
                        <strong>{formatRaceDate(goalStartDate || todayISO)} a {formatRaceDate(effectiveGoalEndDate)}</strong>,{" "}
                        {planPeriod.days} dia{planPeriod.days === 1 ? "" : "s"} ({planPeriod.calendarWeeks}{" "}
                        semana{planPeriod.calendarWeeks === 1 ? "" : "s"} no calendário).
                        Gera só os treinos entre essas datas, nos dias do modelo
                        {goalKmText.trim() ? `, mirando a meta de ${goalKmText.trim()} km` : ""} — os meses de
                        preparação ficam de lado. Você revisa e aprova; para o aluno continua
                        aparecendo só a semana atual.
                      </p>
                    )
                  ) : goalWeeks && goalInput.goalKm ? (
                    <p className="muted">
                      {goalInput.monthsFromDate && goalInput.goalDate
                        ? <>A <strong>data da meta manda no prazo</strong>: {formatGoalDateLabel(goalInput.goalDate)} são
                          {" "}~{goalInput.months} {goalInput.months === 1 ? "mês" : "meses"} de preparação. </>
                        : null}
                      Gera <strong>{goalWeeks} semanas</strong> de treinos mirando {formatDistanceKm(goalInput.goalKm)} km
                      {" "}({GOAL_FOCUS_LABEL[goalFocus].toLowerCase()}),
                      com subida gradual, recuperação a cada 4ª semana e polimento no fim.
                      Você revisa e aprova o período inteiro; para o aluno continua aparecendo só a semana atual.
                    </p>
                  ) : (
                    <p className="muted">
                      Preencha a meta e os meses — ou a data da meta, ex.: junho de 2027 — para gerar o período inteiro.
                      Para uma planilha com data certa, ex.: só o resto de dezembro, preencha a
                      data de início e a data de fim da planilha. Deixando tudo vazio, gera o ciclo
                      de 4–5 semanas como antes.
                    </p>
                  )}
                  <div className="actions">
                    <button className="btn primary" disabled={busy} onClick={generateDraft}>
                      {busy ? "Gerando..." : hasCreationRequest ? "Gerar rascunho pelo meu pedido" : hasPlanEnd ? "Gerar rascunho da planilha (início a fim)" : goalWeeks ? `Gerar rascunho do período (${goalWeeks} semanas)` : "Gerar rascunho do ciclo"}
                    </button>
                    {draft && <button className="btn blue" onClick={approveDraft}>Aprovar e publicar</button>}
                    {draft && <button className="btn danger" onClick={() => { setDraft(null); setPdfImport(null); }}>Descartar rascunho</button>}
                  </div>
                </div>
                <div className="form" style={{ marginTop: 18 }}>
                  <h3>Copiar treino de outro aluno</h3>
                  <p className="muted">
                    A estrutura vai a mesma para <strong>{selectedStudent.name}</strong> — mesmos treinos,
                    títulos, distâncias, repetições e blocos. Só mudam as zonas, o pace e a velocidade,
                    automaticamente conforme o nível e as zonas de quem recebe a cópia. Gera rascunho
                    editável a partir da Data de início da planilha acima; nada publica direto.
                  </p>
                  <div className="form-row">
                    <label>Aluno de origem
                      <select value={copySourceStudent?.id || ""} onChange={(e) => { setCopySourceStudentId(e.target.value); setCopyPlanId(""); }}>
                        {creationStudents.filter((student) => student.id !== selectedStudent.id).map((student) => (
                          <option key={student.id} value={student.id}>{student.name} — {student.level}</option>
                        ))}
                      </select>
                    </label>
                    <label>Planilha do aluno de origem
                      <select value={selectedCopyPlan?.id || ""} disabled={!copyPlanOptions.length}
                        onChange={(e) => setCopyPlanId(e.target.value)}>
                        {copyPlanOptions.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.title}{plan.startsOn ? ` · ${formatRaceDate(plan.startsOn)}` : ""} · {plan.workoutsCount} treinos
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {copySourceStudent && selectedCopyPlan ? (
                    <p className="muted">
                      Origem: <strong>{copySourceStudent.name}</strong> ({copySourceStudent.level}) · {selectedCopyPlan.title}
                      {selectedCopyPlan.startsOn ? ` de ${formatRaceDate(selectedCopyPlan.startsOn)}` : ""}
                      {selectedCopyPlan.endsOn ? ` a ${formatRaceDate(selectedCopyPlan.endsOn)}` : ""} · {selectedCopyPlan.workoutsCount} treinos ·{" "}
                      {formatKmBR(selectedCopyPlan.weeklyKm)} km/semana · maior treino de {formatKmBR(selectedCopyPlan.biggestKm)} km.
                      Destino: <strong>{selectedStudent.name}</strong> ({selectedCreationLevel})
                      {selectedStudent.zones?.Z5?.pace && !["—", "-"].includes(selectedStudent.zones.Z5.pace.trim())
                        ? <> · zonas dele, Z5 {selectedStudent.zones.Z5.pace}</>
                        : <> · ⚠️ sem zonas cadastradas: a cópia mostra só a zona, sem pace inventado</>}.
                    </p>
                  ) : (
                    <p className="notice" role="status">
                      {copySourceStudent
                        ? `${copySourceStudent.name} ainda não tem planilha publicada para copiar.`
                        : "Cadastre outro aluno com planilha publicada para poder copiar."}
                    </p>
                  )}
                  <div className="actions">
                    <button type="button" className="btn blue" disabled={busy || !copySourceStudent || !selectedCopyPlan}
                      onClick={copyDraftFromStudent}>
                      Copiar para {selectedStudent.name}
                    </button>
                  </div>
                </div>
                <div className="form" style={{ marginTop: 18 }}>
                  <h3>Ou importar os treinos que você já montou em PDF</h3>
                  <p className="muted">
                    Escolha o aluno acima e envie o PDF do mês (ex.: dezembro). O app lê o arquivo aqui mesmo,
                    separa as semanas e os treinos de cada dia e monta o rascunho abaixo com o seu texto.
                    Nada é publicado sem você conferir, ajustar e aprovar.
                  </p>
                  <label>Arquivo PDF dos treinos
                    <input type="file" accept=".pdf,application/pdf" disabled={busy}
                      onChange={(e) => { void handlePdfFile(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  {pdfImport && (
                    <p className="muted">
                      Arquivo lido: {pdfImport.fileName}
                      {pdfImport.athleteName ? ` · atleta no PDF: ${pdfImport.athleteName}` : ""}
                      {" "}· {pdfImport.recognized ? `${pdfImport.draft.workouts.length} treinos reconhecidos` : "tabela não reconhecida, texto no rascunho"}.
                    </p>
                  )}
                  {pdfImport && (
                    <details>
                      <summary>Ver o texto extraído do PDF para conferir</summary>
                      <textarea readOnly rows={10} value={pdfImport.rawText} style={{ width: "100%", marginTop: 8 }} />
                    </details>
                  )}
                </div>
              </article>
              <article className="card">
                <h2>Provas de {selectedStudent.name}</h2>
                {racesAvailable === false ? (
                  <p className="notice" role="status">
                    <strong>Provas ainda não ativadas.</strong> Execute uma vez o SQL
                    {" "}<strong>yesplay-provas.sql</strong> no editor SQL do Supabase.
                    Enquanto isso, a Criação de treinos monta os treinos sem prova alvo, como antes.
                    {" "}<button type="button" className="btn small" onClick={() => void loadRaces()}>Tentar de novo</button>
                  </p>
                ) : selectedTargetRace ? (
                  <p className="notice success" role="status">
                    🎯 <strong>{raceTargetLabel(selectedTargetRace)}</strong>
                    {selectedTargetRace.goalTime ? <> · tempo alvo {selectedTargetRace.goalTime}{goalPaceLabel(selectedTargetRace) ? ` (${goalPaceLabel(selectedTargetRace)})` : ""}</> : null}
                    <br />
                    <span className="muted">
                      Ao gerar o rascunho, o ciclo mira essa prova: semana da prova leve (taper),
                      prova como treino alvo do dia dela e longo subindo de forma gradual.
                      Você revisa, edita e só publica com sua aprovação.
                    </span>
                  </p>
                ) : (
                  <p className="muted">
                    Nenhuma prova futura cadastrada para este aluno. Cadastre abaixo (ou peça para ele
                    cadastrar em <strong>Minhas provas</strong>) e a Criação de treinos passa a montar os treinos
                    mirando a prova alvo.
                  </p>
                )}
                {!!selectedStudentRaces.length && (
                  <div className="list" style={{ marginTop: 12 }}>
                    {selectedStudentRaces.map((race) => (
                      <RaceRow key={race.id} race={race} isTarget={race.id === selectedTargetRace?.id}
                        onEdit={editRace} onDelete={(item) => void deleteRace(item)} busy={raceBusy} />
                    ))}
                  </div>
                )}
                <form className="form" id="formulario-prova" style={{ marginTop: 16 }} onSubmit={(event) => void saveRace(event, selectedStudent)}>
                  <h3>{editingRaceId ? "Editar prova" : `Adicionar prova para ${selectedStudent.name}`}</h3>
                  <RaceFields form={raceForm} onChange={setRaceForm} />
                  <div className="actions">
                    <button className="btn primary" disabled={raceBusy}>{raceBusy ? "Salvando..." : editingRaceId ? "Salvar prova" : "Adicionar prova"}</button>
                    {editingRaceId && (
                      <button type="button" className="btn" onClick={() => { setEditingRaceId(null); setRaceForm(emptyRaceForm); }}>Cancelar edição</button>
                    )}
                  </div>
                </form>
              </article>
              {draft ? (
                <article className="card">
                  <h2>Rascunho editável — {draft.weeks} semanas{draft.goalKm ? ` · meta de ${formatDistanceKm(draft.goalKm)} km` : ""}</h2>
                  {(selectedStudent.injuryHistory || selectedStudent.healthConditions) && (
                    <p className="notice error" role="alert">
                      ⚠️ Atenção à ficha de saúde antes de aprovar:
                      {selectedStudent.injuryHistory ? ` lesão — ${selectedStudent.injuryHistory}.` : ""}
                      {selectedStudent.healthConditions ? ` saúde — ${selectedStudent.healthConditions}.` : ""}
                      {" "}Ajuste os treinos se precisar; nada é publicado sem sua aprovação.
                    </p>
                  )}
                  <label className="form">Resumo do ciclo
                    <textarea value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} />
                  </label>
                  <p className="muted">
                    Toque numa semana para abrir e editar os treinos dela. Ao aprovar, o período
                    inteiro é publicado de uma vez — e o aluno continua vendo só a semana atual.
                  </p>
                  {[...new Set(draft.workouts.map((workout) => workout.week))].sort((a, b) => a - b).map((week) => {
                    const weekWorkouts = draft.workouts.filter((workout) => workout.week === week);
                    const weekPlan = draft.weekPlans?.find((item) => item.week === week);
                    const weekVolume = weekWorkouts.reduce((sum, workout) => sum + workoutTotalKm(workout), 0);
                    const firstDate = weekPlan?.startsOn || weekWorkouts.find((workout) => workout.scheduledOn)?.scheduledOn;
                    const lastDate = weekPlan?.endsOn || [...weekWorkouts].reverse().find((workout) => workout.scheduledOn)?.scheduledOn;
                    const shortDate = (iso?: string) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "";
                    return (
                      <details key={week} open={week === 1} style={{ marginTop: 12 }}>
                        <summary style={{ cursor: "pointer", fontWeight: 700, padding: "10px 0" }}>
                          Semana {week}
                          {weekPlan ? ` · ${weekPlan.phase}` : ""}
                          {firstDate && lastDate ? ` · ${shortDate(firstDate)} a ${shortDate(lastDate)}` : ""}
                          {` · ${formatKmBR(weekVolume)} km · ${weekWorkouts.length} treinos`}
                        </summary>
                        <div className="list">
                    {weekWorkouts.map((workout) => (
                      <div className="row" key={workout.id}>
                        <div style={{ flex: 1 }}>
                          <p className="workout-day">Semana {workout.week} · {workoutDayLabel(workout)}</p>
                          <div className="form">
                            <label>Título do treino
                              <input value={workout.title} onChange={(e) => setDraft({
                                ...draft,
                                workouts: draft.workouts.map((item) => item.id === workout.id ? { ...item, title: e.target.value } : item),
                              })} />
                            </label>
                            <label>Distância total do treino (km) — soma de todos os blocos
                              <input inputMode="decimal" value={String(workoutTotalKm(workout)).replace(".", ",")} onChange={(e) => setDraft({
                                ...draft,
                                workouts: draft.workouts.map((item) => item.id === workout.id
                                  ? { ...item, distanceKm: Number(e.target.value.replace(",", ".")) || 0 } : item),
                              })} />
                            </label>
                          </div>
                          <label className="form">Descrição (treino forte vem em blocos: educativos, aquecimento, treino alvo e desaquecimento)
                            <textarea rows={Math.max(4, workout.description.split("\n").length + 2)} value={workout.description} onChange={(e) => setDraft({
                              ...draft,
                              workouts: draft.workouts.map((item) => item.id === workout.id ? { ...item, description: e.target.value, distanceKm: workoutTotalKm({ description: e.target.value, distanceKm: item.distanceKm }) } : item),
                            })} />
                          </label>
                          <button className="btn small danger" onClick={() => setDraft({
                            ...draft,
                            workouts: draft.workouts.filter((item) => item.id !== workout.id),
                          })}>Remover este treino do rascunho</button>
                        </div>
                      </div>
                    ))}
                        </div>
                      </details>
                    );
                  })}
                  <div className="actions" style={{ marginTop: 16 }}>
                    <button className="btn blue" onClick={approveDraft}>Aprovar e publicar o período inteiro</button>
                    <button className="btn danger" onClick={() => { setDraft(null); setPdfImport(null); }}>Descartar rascunho</button>
                  </div>
                </article>
              ) : (
                <article className="card"><h2>Nenhum rascunho aberto</h2><p className="muted">Escolha o aluno e gere o ciclo ou importe o PDF do mês. Você poderá editar cada treino antes de publicar. Para olhar ou editar treinos de um ciclo já publicado, toque em <strong>Treinos do aluno</strong> no menu.</p></article>
              )}
            </section>
          )}

          {view === "treinos" && role === "coach" && (
            <section className="grid" aria-labelledby="titulo-treinos-aluno">
              <article className="card">
                <h2 id="titulo-treinos-aluno">Treinos já gerados do aluno</h2>
                {statusNotice && <p className="notice success" role="status" style={{ marginBottom: 12 }}>{statusNotice}</p>}
                <p className="muted">
                  Aqui você olha todos os ciclos já publicados do aluno, semana a semana, e edita
                  qualquer treino: título, data, distância e descrição. Ao salvar, o aluno vê a
                  mudança em <strong>Minha semana</strong> (se a data nova cair na semana dele).
                  Editar não apaga o feedback que ele já enviou nem mexe na evolução e no ranking.
                </p>
                {students.length ? (
                  <label className="form">Aluno
                    <select value={selectedStudent?.id || ""} onChange={(e) => { setSelectedStudentId(e.target.value); setEditingWorkoutId(null); setDeleteWorkoutsOpen(false); setDeleteWorkoutsConfirmPassword(""); setDeleteActivePlanOpen(false); setDeleteActivePlanDone(null); }}>
                      {students.map((student) => (
                        <option key={student.id} value={student.id}>{student.name}</option>
                      ))}
                    </select>
                  </label>
                ) : <p className="muted">Nenhum aluno cadastrado ainda. Cadastre em Alunos para ver os treinos aqui.</p>}
                {selectedStudent && (() => {
                  const own = workouts.filter((workout) => workout.studentId === selectedStudent.id);
                  const count = (status: WorkoutStatus) => own.filter((workout) => workout.status === status).length;
                  const options: { id: PublishedWorkoutFilter; label: string }[] = [
                    { id: "todos", label: `Todos (${own.length})` },
                    { id: "feitos", label: `Só feitos (${count("feito")})` },
                    { id: "adaptados", label: `Adaptados (${count("adaptado")})` },
                    // Atalho para o treinador achar no celular os treinos
                    // sincronizados (Dados do Strava + parciais) sem rolar
                    // a planilha inteira de janeiro/dezembro.
                    ...(own.some((workout) => workout.strava)
                      ? [{ id: "strava" as PublishedWorkoutFilter, label: `🏃 Strava (${own.filter((workout) => workout.strava).length})` }]
                      : []),
                    ...(own.some((workout) => workout.garmin)
                      ? [{ id: "garmin" as PublishedWorkoutFilter, label: `⌚ Garmin (${own.filter((workout) => workout.garmin).length})` }]
                      : []),
                    ...(own.some((workout) => workout.polar)
                      ? [{ id: "polar" as PublishedWorkoutFilter, label: `❤️ Polar (${own.filter((workout) => workout.polar).length})` }]
                      : []),
                    { id: "nao-feitos", label: `Não feitos (${filterPublishedWorkouts(own, "nao-feitos").length})` },
                  ];
                  return (
                    <div className="actions" style={{ marginTop: 12 }} role="group" aria-label="Filtrar treinos do aluno">
                      {options.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          className={`btn small${workoutFilter === option.id ? " primary" : ""}`}
                          aria-pressed={workoutFilter === option.id}
                          onClick={() => { setWorkoutFilter(option.id); setEditingWorkoutId(null); }}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  );
                })()}
                {renderDeleteActivePlan()}
                {selectedStudent && workouts.some((workout) => workout.studentId === selectedStudent.id) && !deleteWorkoutsOpen && (
                  <div className="actions" style={{ marginTop: 14 }}>
                    <button className="btn small danger" disabled={deleteWorkoutsBusy} onClick={askDeleteStudentWorkouts}>
                      Excluir todos os treinos
                    </button>
                  </div>
                )}
                {selectedStudent && deleteWorkoutsOpen && (
                  <div className="notice error" id="excluir-treinos-aluno" role="alert" style={{ marginTop: 14 }}>
                    <h3>Excluir todos os treinos de {selectedStudent.name}?</h3>
                    <p>
                      Apaga os ciclos, os treinos e o feedback dele — junto vão a evolução,
                      o ranking e os alertas de feedback. <strong>Não tem volta.</strong>
                    </p>
                    <p>
                      Continua tudo o resto: cadastro, zonas, ficha de saúde, mensagens,
                      provas, pagamentos, convite e conta. Depois você cria os treinos
                      novos em <strong>Criação de treinos</strong>.
                    </p>
                    <label className="form">Digite a senha para confirmar
                      <input
                        id="excluir-treinos-aluno-senha"
                        type="password"
                        placeholder="Senha de confirmação"
                        value={deleteWorkoutsConfirmPassword}
                        onChange={(e) => setDeleteWorkoutsConfirmPassword(e.target.value)}
                        autoComplete="off"
                      />
                    </label>
                    <div className="actions" style={{ marginTop: 10 }}>
                      <button
                        className="btn danger"
                        disabled={deleteWorkoutsBusy || !deletePasswordMatches(deleteWorkoutsConfirmPassword)}
                        onClick={() => void deleteStudentWorkouts()}
                      >
                        {deleteWorkoutsBusy ? "Excluindo..." : "Excluir todos os treinos para sempre"}
                      </button>
                      <button className="btn" disabled={deleteWorkoutsBusy} onClick={() => { setDeleteWorkoutsOpen(false); setDeleteWorkoutsConfirmPassword(""); }}>
                        Cancelar, não excluir
                      </button>
                    </div>
                  </div>
                )}
              </article>
              {selectedStudent && !!coachAvulsas.length && (
                <article className="card">
                  <h3>🏁 Corridas avulsas (provas e fora da planilha)</h3>
                  <p className="muted">Não contam no ranking. Feedback que o aluno postou na corrida — e o seu, no botão Dar feedback:</p>
                  <div className="list">
                    {coachAvulsas.map((activity) => (
                      <div className="row" key={`treinos-${activity.source}-${activity.id}`}>
                        <div>
                          <h3>{activity.source === "strava" ? "🏃 Strava" : "⌚ Garmin"} · {activity.localDate.slice(8, 10)}/{activity.localDate.slice(5, 7)} · {String(activity.distanceKm).replace(".", ",")} km</h3>
                          {activity.avgHeartRate ? <p className="muted">FC média {Math.round(activity.avgHeartRate)} bpm</p> : null}
                          <p className="muted"><strong>{avulsaFeedbackLabel(activity)}</strong></p>
                          {renderCoachCommentBlock({ kind: "activity", source: activity.source, activityId: activity.id })}
                          <div className="actions" style={{ marginTop: 8 }}>
                            {renderCoachCommentButton({ kind: "activity", source: activity.source, activityId: activity.id }, selectedStudent.id)}
                          </div>
                          {renderCoachCommentForm({ kind: "activity", source: activity.source, activityId: activity.id })}
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              )}
              {selectedStudent && (() => {
                const allGroups = groupPublishedWorkouts(workouts, selectedStudent.id, "todos", todayISO);
                const groups = groupPublishedWorkouts(workouts, selectedStudent.id, workoutFilter, todayISO);
                if (!allGroups.length) {
                  return (
                    <article className="card">
                      <h3>Nenhum treino publicado para {selectedStudent.name} ainda</h3>
                      <p className="muted">
                        Crie os treinos ou importe o PDF do mês em <strong>Criação de treinos</strong>,
                        confira o rascunho e toque em <strong>Aprovar e publicar</strong>. Depois os
                        treinos aparecem aqui para você rever e editar quando quiser.
                      </p>
                      <div className="actions">
                        <button className="btn blue" onClick={() => setView("gerador")}>Criação de treinos de {selectedStudent.name}</button>
                      </div>
                    </article>
                  );
                }
                if (!groups.length) {
                  const emptyLabel = workoutFilter === "feitos"
                    ? "Nenhum treino feito ainda"
                    : workoutFilter === "adaptados"
                      ? "Nenhum treino adaptado ainda"
                      : workoutFilter === "strava"
                        ? "Nenhum treino sincronizado do Strava ainda"
                        : workoutFilter === "garmin"
                          ? "Nenhum treino sincronizado do Garmin ainda"
                        : "Nenhum treino não feito ou sem registro";
                  return (
                    <article className="card">
                      <h3>{emptyLabel}</h3>
                      <p className="muted">
                        {selectedStudent.name} ainda não registrou treino assim. Toque em <strong>Todos</strong> para
                        ver a planilha inteira dele.
                      </p>
                      <div className="actions">
                        <button className="btn blue" onClick={() => setWorkoutFilter("todos")}>Ver todos os treinos</button>
                      </div>
                    </article>
                  );
                }
                return groups.map((group) => (
                  <article className="card" key={group.key}>
                    <h3>{group.title}</h3>
                    <p className="muted">
                      {group.workouts.length} treino{group.workouts.length === 1 ? "" : "s"}{" "}
                      {workoutFilter === "feitos" ? "feito" : workoutFilter === "adaptados" ? "adaptado" : workoutFilter === "nao-feitos" ? "não feito" : workoutFilter === "strava" ? "do Strava" : workoutFilter === "garmin" ? "do Garmin" : "publicado"}
                      {group.workouts.length === 1 ? "" : "s"}
                      {group.startsOn ? ` · início em ${formatWorkoutDate(group.startsOn)}` : ""}
                    </p>
                    {group.weeks.map(({ week, workouts: weekWorkouts, period }) => (
                      <details key={week} open={period !== "passada"} style={{ marginTop: 16 }}>
                        <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                          Semana {week}
                          {period === "atual" ? " · semana atual" : period === "passada" ? " · já passou (toque para ver)" : period === "proxima" ? " · próxima" : ""}
                        </summary>
                        <div className="list">
                          {weekWorkouts.map((workout) => (
                            <div className="row" key={workout.id}>
                              <div style={{ flex: 1 }}>
                                <p className="workout-day">Semana {workout.week} · {workoutDayLabel(workout)}</p>
                                {editingWorkoutId === workout.id ? (
                                  <form
                                    className="form"
                                    style={{ marginTop: 10 }}
                                    onSubmit={(event) => { event.preventDefault(); void savePublishedWorkout(workout); }}
                                  >
                                    <label>Título do treino
                                      <input value={workoutEditForm.title} onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, title: e.target.value })} />
                                    </label>
                                    <div className="form-row">
                                      <label>Data do treino
                                        <input type="date" value={workoutEditForm.scheduledOn} onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, scheduledOn: e.target.value })} />
                                      </label>
                                      <label>Distância planejada (km)
                                        <input inputMode="decimal" value={workoutEditForm.distanceKm} onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, distanceKm: e.target.value })} />
                                      </label>
                                    </div>
                                    <label>Descrição (treino forte vem em blocos: educativos, aquecimento, treino alvo e desaquecimento)
                                      <textarea
                                        rows={Math.max(4, workoutEditForm.description.split("\n").length + 2)}
                                        value={workoutEditForm.description}
                                        onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, description: e.target.value })}
                                      />
                                    </label>
                                    {(workout.feedback || workout.status !== "pendente") && (
                                      <p className="muted">
                                        Este treino já tem registro do aluno ({statusLabel[workout.status].toLowerCase()}).
                                        Salvar a edição não apaga o feedback, a evolução nem o ranking.
                                      </p>
                                    )}
                                    <div className="actions">
                                      <button className="btn primary" disabled={workoutEditBusy}>
                                        {workoutEditBusy ? "Salvando..." : "Salvar alterações"}
                                      </button>
                                      <button type="button" className="btn" disabled={workoutEditBusy} onClick={() => setEditingWorkoutId(null)}>
                                        Cancelar
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <>
                                    <h3>{workout.title} · {formatWorkoutKmBR(workoutTotalKm(workout))}</h3>
                                    <WorkoutDescription description={workout.description} />
                                    <StravaDataBlock workout={workout} />
                                    <GarminDataBlock workout={workout} />
                        <PolarDataBlock workout={workout} />
                                    <PolarDataBlock workout={workout} />
                                    {(workout.effort || workout.pain) && (
                                      <p className="muted">
                                        {workout.effort ? `Esforço ${workout.effort}/10` : ""}
                                        {workout.effort && workout.pain ? " · " : ""}
                                        {workout.pain ? `Dor: ${workout.pain}` : ""}
                                      </p>
                                    )}
                                    {workout.feedback && <p className="muted">Feedback do aluno: {workout.feedback}</p>}
                                    {renderStatusCorrection(workout)}
                                    {renderCoachCommentBlock({ kind: "workout", workoutId: workout.id })}
                                    <div className="actions" style={{ marginTop: 10 }}>
                                      {canCoachCommentOnWorkout(workout) && renderCoachCommentButton({ kind: "workout", workoutId: workout.id }, workout.studentId)}
                                      <button className="btn small blue" onClick={() => startEditPublishedWorkout(workout)}>
                                        Editar este treino
                                      </button>
                                      <button className="btn small danger" disabled={deleteWorkoutBusy} onClick={() => { setDeleteWorkoutTargetId(workout.id); setError(""); }}>
                                        Excluir este treino
                                      </button>
                                    </div>
                                    {renderCoachCommentForm({ kind: "workout", workoutId: workout.id })}
                                    {deleteWorkoutTargetId === workout.id && (
                                      <div className="notice error" role="alert" style={{ marginTop: 10 }}>
                                        <p>{singleWorkoutDeletionConfirmation(selectedStudent.name, workout)}</p>
                                        <div className="actions" style={{ marginTop: 10 }}>
                                          <button className="btn danger" disabled={deleteWorkoutBusy} onClick={() => void deleteSingleWorkout(workout)}>
                                            {deleteWorkoutBusy ? "Excluindo..." : "Confirmar, excluir este treino"}
                                          </button>
                                          <button className="btn" disabled={deleteWorkoutBusy} onClick={() => setDeleteWorkoutTargetId(null)}>
                                            Cancelar, não excluir
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                              <span className={`pill ${workout.status}`}>{statusLabel[workout.status]}</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    ))}
                  </article>
                ));
              })()}
            </section>
          )}

          {view === "pagamentos" && role === "coach" && (
            <section className="grid" aria-labelledby="titulo-pagamentos">
              <article className="card">
                <h2 id="titulo-pagamentos">Mensalidades Pix</h2>
                <p className="muted">
                  {billingActive ? (
                    <>
                      O aluno gera o Pix do mês direto para a sua chave, sem taxa, e toca em “Já paguei” para te avisar.
                      Confira o valor na sua conta e toque em <strong>Marcar como paga</strong> para liberar o acesso dele.
                      Vencimento dia {billingSettings.dueDay} ({formatBillingDayMonth(billingSchedule.due)} neste ciclo).
                      Aviso automático ao aluno no vencimento ({formatBillingDayMonth(billingSchedule.due)}) e aos
                      10 dias de atraso ({formatBillingDayMonth(billingSchedule.overdue10)}); quem não pagar fica
                      bloqueado em {formatBillingDayMonth(billingSchedule.block)}. Quem já pagou — inclusive
                      adiantado — ou tocou “Já paguei” e aguarda sua conferência não recebe aviso.
                    </>
                  ) : (
                    <>
                      A cobrança fica ativa a partir de <strong>{formatBillingDate(billingSettings.billingStartDate)}</strong>{" "}
                      ({billingStartLabel(billingSettings)}), com vencimento dia {billingSettings.dueDay}. Até lá você não
                      precisa gerar cobrança: ninguém é cobrado, não há atraso e ninguém é bloqueado por mensalidade.
                      O primeiro vencimento é {formatBillingDate(billingCycle.dueDate)} e o bloqueio, para quem não pagar,
                      é 15 dias depois ({formatBillingDate(billingCycle.blockDate)}). Quem pagar adiantado você já pode
                      marcar como pago aqui embaixo: assim ele não recebe aviso de cobrança.
                    </>
                  )}{" "}
                  Aluno bloqueado manualmente continua bloqueado mesmo com a mensalidade paga, até você desbloquear.
                </p>
                <form className="form" onSubmit={saveBillingSettings} style={{ marginBottom: 14 }}>
                  <div className="form-row">
                    <label>Cobrança ativa a partir de
                      <input type="date" value={billingForm.billingStartDate}
                        onChange={(e) => setBillingForm({ ...billingForm, billingStartDate: e.target.value })} />
                    </label>
                    <label>Dia do vencimento (todos os alunos)
                      <input type="number" min={1} max={28} inputMode="numeric" value={billingForm.dueDay}
                        onChange={(e) => setBillingForm({ ...billingForm, dueDay: e.target.value })} />
                    </label>
                  </div>
                  <p className="muted">
                    Troque a data quando quiser: a cobrança só começa na data escolhida e o vencimento passa a ser
                    nesse dia todo mês, com bloqueio 15 dias depois. Para mudar só um aluno, use o campo
                    “Vencimento deste aluno (dia)” no cartão dele aqui embaixo — quem tem dia próprio não muda
                    quando você troca o dia geral.
                    {configured && billingSettingsAvailable === false
                      ? " Para salvar de verdade, execute uma vez o SQL yesplay-mensalidade-janeiro-2027.sql no Supabase; enquanto isso vale o padrão janeiro de 2027, dia 10."
                      : ""}
                  </p>
                  <div className="actions">
                    <button className="btn primary small" disabled={billingBusy}>
                      {billingBusy ? "Salvando..." : "Salvar data da cobrança"}
                    </button>
                  </div>
                </form>
                <label className="form">Pesquisar aluno pelo nome
                  <input type="search" placeholder="Digite o nome do aluno" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
                </label>
                {pixCharge && <PixChargeCard charge={pixCharge} onCopy={copyText} />}
                <div className="list" style={{ marginTop: 14 }}>
                  {filteredStudents.map((student) => (
                    <div className="row" key={student.id}>
                      <div>
                        <h3>{student.name}</h3>
                        <p className="muted">{formatBRL(studentFee(student))} · {isStudentPaused(student) ? "pausado — sem mensalidade" : billingActive ? `vencimento dia ${studentBillingSettings(billingSettings, student.billingDueDay).dueDay}${student.billingDueDay ? " (dia próprio deste aluno)" : " (dia geral)"}` : `mensalidade começa em ${billingStartLabel(billingSettings)}`} · {student.email}{student.manualBlock ? " · bloqueado manualmente" : ""}{paidReportedByStudent[student.id] && !student.paymentPaid ? " · informou que pagou — aguardando sua conferência" : ""}</p>
                        <div className="form-row" style={{ marginTop: 8 }}>
                          <label>Vencimento deste aluno (dia)
                            <input type="number" min={1} max={28} inputMode="numeric" placeholder={`geral: dia ${billingSettings.dueDay}`}
                              value={dueDayForm[student.id] ?? (student.billingDueDay ? String(student.billingDueDay) : "")}
                              onChange={(e) => setDueDayForm((current) => ({ ...current, [student.id]: e.target.value }))} />
                          </label>
                        </div>
                        <div className="actions" style={{ marginTop: 8 }}>
                          <button className="btn small primary" disabled={dueDayBusyId === student.id}
                            onClick={() => void saveStudentDueDay(student, dueDayForm[student.id] ?? (student.billingDueDay ? String(student.billingDueDay) : ""))}>
                            {dueDayBusyId === student.id ? "Salvando..." : "Salvar vencimento deste aluno"}
                          </button>
                          {!!student.billingDueDay && (
                            <button className="btn small" disabled={dueDayBusyId === student.id}
                              onClick={() => void saveStudentDueDay(student, "")}>
                              Voltar ao dia geral (dia {billingSettings.dueDay})
                            </button>
                          )}
                        </div>
                        {!!dueDayMessage[student.id] && <p className="muted" style={{ marginTop: 8 }}>{dueDayMessage[student.id]}</p>}
                      </div>
                      <div className="actions">
                        <span className={`pill ${student.manualBlock ? "bloqueado" : billingActive ? student.paymentStatus : "pendente"}`}>{paymentPillLabel(student, billingSettings, billingActive)}</span>
                        <button className="btn small" disabled={busy || !billingActive || isBillingExemptForMonth(student, studentCycle(student).referenceMonth)} onClick={() => createPix(student)}>Gerar Pix</button>
                        <button className="btn small primary" disabled={busy || isBillingExemptForMonth(student, studentCycle(student).referenceMonth) || student.paymentPaid || student.paymentStatus === "pago"} onClick={() => markPaymentPaid(student)}>
                          {student.paymentPaid || student.paymentStatus === "pago" ? "Mensalidade paga" : "Marcar como paga"}
                        </button>
                        <button className={`btn small ${student.manualBlock ? "blue" : "danger"}`} disabled={busy} onClick={() => toggleManualBlock(student)}>{student.manualBlock ? "Desbloquear" : "Bloquear"}</button>
                        <button className="btn small blue" disabled={busy || !billingActive || isBillingExemptForMonth(student, studentCycle(student).referenceMonth)} onClick={() => sendWhatsApp(student,
                          `Olá, ${student.name.replace(" (demo)", "")}! Sua mensalidade da YesPlay Runners é ${formatBRL(studentFee(student))} e vence dia ${studentBillingSettings(billingSettings, student.billingDueDay).dueDay}. Pague pelo Pix enviado no app para manter seu acesso liberado.`)}>
                          Avisar no WhatsApp
                        </button>
                      </div>
                    </div>
                  ))}
                  {!students.length && <p className="muted">Nenhum aluno cadastrado ainda.</p>}
                  {!!students.length && !filteredStudents.length && <p className="muted">Nenhum aluno encontrado com esse nome.</p>}
                </div>
              </article>
            </section>
          )}

          {view === "alertas" && role === "coach" && (
            <section className="card" aria-labelledby="titulo-alertas">
              <h2 id="titulo-alertas">Notificações para o treinador</h2>
              <p className="muted">Aniversário do aluno, novo aluno no app, feedback, dor, treino perdido, pagamento e mensagem dos alunos. Toque em Excluir para apagar um aviso sem excluir o aluno.</p>
              <div className="list">
                {alerts.map((alert) => (
                  <div className="row" key={alert.id}>
                    <div><h3>{alert.studentName}</h3><p className="muted">{alert.message}</p><p className="muted">{alert.when}</p></div>
                    <div className="actions">
                      {alert.isNew && <span className="pill pago">novo</span>}
                      <span className={`pill ${alert.urgent ? "bloqueado" : "pendente"}`}>{alert.kind === "novo-aluno" ? "novo aluno" : alert.kind}</span>
                      <button className="btn small danger" disabled={deleteBusy} onClick={() => void deleteAlert(alert)}>Excluir</button>
                    </div>
                  </div>
                ))}
                {!alerts.length && <p className="muted">Nenhuma notificação.</p>}
              </div>
            </section>
          )}

          {view === "mensagens" && role === "coach" && (
            <section className="grid two mensagens-grid" aria-labelledby="titulo-mensagens">
              <article className="card" id="lista-conversas">
                <h2 id="titulo-mensagens">Mensagens dos alunos</h2>
                <p className="muted">
                  Conversa privada com cada aluno. Toque em Conversar para começar uma
                  conversa nova ou em Abrir conversa para responder. Mensagem nova dele
                  cai aqui como não lida e também vira alerta no seu painel.
                </p>
                {messagesAvailable === false && (
                  <p className="notice" role="status">
                    <strong>Mensagens ainda não ativadas.</strong> Execute uma vez o SQL
                    {" "}<code>yesplay-mensagens.sql</code> no editor SQL do Supabase.
                    Depois toque em Tentar de novo, sem precisar recarregar o app.
                    {" "}<button type="button" className="btn small blue" onClick={() => void loadMessages()}>Tentar de novo</button>
                  </p>
                )}
                {messagesLoadError && (
                  <p className="notice error" role="alert">
                    {messagesLoadError}
                    {" "}<button type="button" className="btn small blue" onClick={() => void loadMessages()}>Tentar de novo</button>
                  </p>
                )}
                <label className="form" style={{ marginBottom: 14 }}>Buscar aluno
                  <input type="search" placeholder="Digite o nome do aluno" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} />
                </label>
                <div className="list">
                  {conversationSummaries
                    .filter((summary) => {
                      const student = students.find((item) => item.id === summary.studentId);
                      return student && (!messageSearch.trim() || normalizeSearch(student.name).includes(normalizeSearch(messageSearch)));
                    })
                    .map((summary) => {
                      const student = students.find((item) => item.id === summary.studentId);
                      if (!student) return null;
                      return (
                        <div className={`row ${openConversationId === student.id ? "conversa-aberta" : ""}`} key={student.id}>
                          <div>
                            <h3>{student.name}</h3>
                            <p className="muted">
                              {summary.lastMessage
                                ? `${summary.lastMessage.senderRole === "coach" ? "Você: " : ""}${messagePreview(summary.lastMessage.body)}`
                                : "Sem mensagens ainda"}
                            </p>
                            {summary.lastMessage && <p className="muted">{formatMessageTime(summary.lastMessage.createdAt)}</p>}
                          </div>
                          <div className="actions">
                            {summary.unreadCount > 0 && (
                              <span className="pill nao-lida">{summary.unreadCount} não lida{summary.unreadCount > 1 ? "s" : ""}</span>
                            )}
                            <button className="btn small blue" onClick={() => openConversation(student.id)}>
                              {summary.total ? "Abrir conversa" : "Conversar"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  {!students.length && <p className="muted">Nenhum aluno cadastrado ainda.</p>}
                  {!!students.length && messageSearch.trim() && !conversationSummaries.some((summary) => {
                    const student = students.find((item) => item.id === summary.studentId);
                    return student && normalizeSearch(student.name).includes(normalizeSearch(messageSearch));
                  }) && <p className="muted">Nenhum aluno encontrado com esse nome.</p>}
                </div>
              </article>
              <article className={`card conversa-card ${openConversationStudent ? "aberta" : ""}`} id="conversa-aberta">
                {openConversationStudent ? (
                  <>
                    <h2>Conversa com {openConversationStudent.name}</h2>
                    <ChatThread
                      thread={messagesForStudent(messages, openConversationStudent.id)}
                      myRole="coach"
                      otherName={openConversationStudent.name}
                    />
                    <form className="form" style={{ marginTop: 14 }} onSubmit={(event) => sendMessage(event, openConversationStudent)}>
                      <label>Mensagem para {openConversationStudent.name}
                        <textarea
                          id="mensagem-texto-treinador"
                          placeholder="Ex.: Vi seu feedback, hoje pega leve no regenerativo."
                          maxLength={2000}
                          value={messageDraft}
                          onChange={(event) => setMessageDraft(event.target.value)}
                        />
                      </label>
                      <button className="btn primary" disabled={messageBusy || !messageDraft.trim()}>
                        {messageBusy ? "Enviando..." : "Enviar mensagem"}
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => document.getElementById("lista-conversas")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      >
                        Voltar para a lista de alunos
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    <h2>Escolha um aluno</h2>
                    <p className="muted">Toque em Conversar ou Abrir conversa na lista de alunos para escrever. A conversa abre aqui, com o campo de mensagem.</p>
                  </>
                )}
              </article>
            </section>
          )}

          {view === "mensagens" && (role === "student" || role === "blocked" || role === "paused") && currentStudent && (
            <section className="card" aria-labelledby="titulo-mensagens-aluno">
              <h2 id="titulo-mensagens-aluno">Mensagens com o treinador</h2>
              <p className="muted">
                {role === "paused"
                  ? "Sua conta está pausada: seus treinos antigos e sua evolução estão guardados e não há mensalidade enquanto estiver pausado. Fale com o treinador por aqui para combinar a volta."
                  : role === "blocked"
                    ? "Mesmo com o acesso bloqueado, você pode falar com o treinador por aqui para resolver a mensalidade. Seus treinos voltam assim que ele liberar."
                    : "Tire dúvidas do treino, avise imprevistos e conte como está se sentindo. O treinador recebe um alerta a cada mensagem sua."}
              </p>
              {messagesAvailable === false && (
                <p className="notice" role="status">
                  <strong>Mensagens ainda não ativadas.</strong> O treinador está ligando esse recurso;
                  por enquanto, chame ele no WhatsApp.
                  {" "}<button type="button" className="btn small blue" onClick={() => void loadMessages()}>Tentar de novo</button>
                </p>
              )}
              {messagesLoadError && (
                <p className="notice error" role="alert">
                  {messagesLoadError}
                  {" "}<button type="button" className="btn small blue" onClick={() => void loadMessages()}>Tentar de novo</button>
                </p>
              )}
              <ChatThread
                    thread={messagesForStudent(messages, currentStudent.id)}
                    myRole="student"
                    otherName="Treinador"
                  />
                  <form className="form" style={{ marginTop: 14 }} onSubmit={(event) => sendMessage(event, currentStudent)}>
                    <label>Sua mensagem
                      <textarea
                        id="mensagem-texto-aluno"
                        placeholder="Ex.: Professor, senti o joelho no treino de ontem, posso trocar o de amanhã?"
                        maxLength={2000}
                        value={messageDraft}
                        onChange={(event) => setMessageDraft(event.target.value)}
                      />
                    </label>
                    <button className="btn primary" disabled={messageBusy || !messageDraft.trim()}>
                      {messageBusy ? "Enviando..." : "Enviar ao treinador"}
                    </button>
                  </form>
            </section>
          )}

          {view === "semana" && role === "student" && currentStudent && (
            <section className="grid two" aria-labelledby="titulo-semana">
              <article className="card">
                <h2 id="titulo-semana">Minha semana</h2>
                {statusNotice && <p className="notice success" role="status" style={{ marginBottom: 12 }}>{statusNotice}</p>}
                <p className="muted">
                  {currentStudent.name} · {currentStudent.frequency} dias/semana · objetivo: {currentStudent.goal}
                  <br />
                  Semana de {studentWeekLabel()} (segunda a domingo)
                  {studentWeekWindow().isNextWeek
                    ? " — já é a semana seguinte; se tiver treino ou prova hoje (domingo), ele aparece no topo"
                    : ""}.
                  A próxima semana aparece no domingo.
                </p>
                <div className="list">
                  {studentWeekWorkouts.map((workout) => (
                    <div className="row" key={workout.id}>
                      <div>
                        <p className="workout-day">{workoutDayLabel(workout)}</p>
                        <h3>{workout.title} · {formatWorkoutKmBR(workoutTotalKm(workout))}</h3>
                        <WorkoutDescription description={workout.description} />
                        <StravaDataBlock workout={workout} />
                        <GarminDataBlock workout={workout} />
                        {workout.feedback && <p className="muted">Seu feedback: {workout.feedback}</p>}
                        {renderCoachCommentBlock({ kind: "workout", workoutId: workout.id })}
                        {hasPostedFeedback(workout) && (
                          <p className="muted"><strong>{workout.effort ? `Feedback postado ✓ · esforço ${workout.effort}/10` : "Treino registrado ✓ — falta completar esforço e dor"}</strong></p>
                        )}
                        {workout.status !== "pendente" && (
                          <div className="actions" style={{ marginTop: 8 }}>
                            <button type="button" className="btn small" onClick={() => openFeedbackEditor(workout)}>
                              {workout.effort ? "Editar esforço e dor" : "Completar esforço e dor"}
                            </button>
                          </div>
                        )}
                        {(["strava", "garmin", "polar"] as const).map((source) => {
                          const linked = (source === "strava" ? stravaStatus : source === "polar" ? polarStatus : garminStatus)?.activities
                            .find((activity) => activity.workoutId === workout.id
                              && isMismatchedLink(activity.localDate, workout.scheduledOn));
                          return linked ? (
                            <div key={source}>
                              {renderUnlinkButton(source, { ...linked, workoutScheduledOn: workout.scheduledOn })}
                            </div>
                          ) : null;
                        })}
                        {renderStatusCorrection(workout)}
                      </div>
                      <span className={`pill ${workout.status}`}>{statusLabel[workout.status]}</span>
                    </div>
                  ))}
                  {!studentWeekWorkouts.length && (
                    <p className="muted">
                      {workouts.some((workout) => workout.studentId === currentStudent.id)
                        ? "Nenhum treino publicado para esta semana. Fala com seu treinador em Mensagens se achar que falta algo."
                        : "Seu treinador ainda não publicou o ciclo desta semana."}
                    </p>
                  )}
                </div>
              </article>
              <article className="card" aria-labelledby="titulo-entenda-teu-treino">
                <h2 id="titulo-entenda-teu-treino">🎥 Entenda teu treino</h2>
                <p className="muted">
                  Vídeo rápido da YesPlay explicando fartlek, intervalado, progressivo,
                  regenerativo, ritmado e ritmo de prova — para tirar a dúvida quando
                  um deles aparecer na tua semana.
                </p>
                <div className="actions" style={{ marginTop: 12 }}>
                  <a
                    className="btn primary"
                    href="https://youtube.com/shorts/hMpJeRWeiCA"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Assistir no YouTube
                  </a>
                </div>
              </article>
              <article className="card" id="strava-sync">
                <h2>🏃 Strava</h2>
                {stravaNotice && <p className="notice success" role="status" style={{ marginBottom: 12 }}>{stravaNotice}</p>}
                {stravaStatus?.setupMissing || stravaStatus?.configured === false ? (
                  <p className="muted">{stravaStatus.message || "A sincronização com o Strava ainda não foi ativada. Registre o treino como antes."}</p>
                ) : stravaStatus?.connected ? (
                  <>
                    <p className="muted">
                      <strong>Strava conectado ✓</strong> Seus treinos feitos entram sozinhos no app
                      e, casando com o treino do dia, já marcam como feito. Depois é só completar
                      esforço e dor em <strong>Como foi o treino?</strong>
                    </p>
                    {stravaStatus.message && (
                      <p className="muted" style={{ marginTop: 6 }}>{stravaStatus.message}</p>
                    )}
                    {!!stravaStatus.activities.length && (
                      <div className="list" style={{ marginTop: 10 }}>
                        {stravaStatus.activities.slice(0, 5).map((activity) => {
                          const linkCandidates = activity.matchKind === "avulso" || activity.matchKind === "excluido"
                            ? manualLinkCandidateIds(activity.localDate, studentWeekWorkouts.map((workout) => ({
                              id: workout.id,
                              scheduledOn: workout.scheduledOn,
                              weekday: workout.weekday,
                              plannedKm: workoutTotalKm(workout),
                              status: workout.status === "pendente" ? "pending" : workout.status,
                              hasFeedback: hasPostedFeedback(workout),
                            })))
                            : [];
                          const chosenWorkoutId = stravaLinkChoice[activity.id] || linkCandidates[0] || "";
                          return (
                          <div className="row" key={activity.id}>
                            <div>
                              <h3>{activity.localDate.slice(8, 10)}/{activity.localDate.slice(5, 7)} · {String(activity.distanceKm).replace(".", ",")} km</h3>
                              <p className="muted">
                                {isMismatchedLink(activity.localDate, activity.workoutScheduledOn) ? "Vinculada a treino de outro dia" : stravaMatchLabel(activity.matchKind)}
                                {activity.avgHeartRate ? ` · FC média ${Math.round(activity.avgHeartRate)} bpm` : ""}
                              </p>
                              {(activity.matchKind === "avulso" || activity.matchKind === "excluido") && !!linkCandidates.length && (
                                <div className="actions" style={{ marginTop: 8, alignItems: "center" }}>
                                  <select
                                    aria-label="Treino da planilha para vincular"
                                    value={chosenWorkoutId}
                                    onChange={(e) => setStravaLinkChoice((current) => ({ ...current, [activity.id]: e.target.value }))}
                                  >
                                    {linkCandidates.map((workoutId) => {
                                      const workout = studentWeekWorkouts.find((item) => item.id === workoutId);
                                      return workout ? (
                                        <option key={workout.id} value={workout.id}>
                                          {workoutDayLabel(workout)} — {workout.title} · {formatWorkoutKmBR(workoutTotalKm(workout))}
                                        </option>
                                      ) : null;
                                    })}
                                  </select>
                                  <button type="button" className="btn small" disabled={stravaBusy || !chosenWorkoutId}
                                    onClick={() => void linkStravaActivity(activity.id, chosenWorkoutId)}>
                                    Vincular a este treino
                                  </button>
                                </div>
                              )}
                              {activity.matchKind === "avulso" && !linkCandidates.length && (
                                <p className="muted" style={{ marginTop: 6 }}>
                                  Se o treinador publicar treino nesse dia depois, toque em
                                  <strong> Buscar últimos 7 dias</strong> que ela casa sozinha.
                                </p>
                              )}
                              {activity.matchKind === "avulso" && renderAvulsaFeedback("strava", activity)}
                              {activity.matchKind === "avulso" && renderCoachCommentBlock({ kind: "activity", source: "strava", activityId: activity.id })}
                              {renderUnlinkButton("strava", activity)}
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="actions" style={{ marginTop: 12 }}>
                      <button type="button" className="btn small" disabled={stravaBusy}
                        onClick={() => { setStravaBusy(true); void syncStrava(7).finally(() => setStravaBusy(false)); }}>
                        Buscar últimos 7 dias
                      </button>
                      <button type="button" className="btn small" disabled={stravaBusy} onClick={() => void disconnectStrava()}>
                        Desconectar Strava
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="muted">
                      Conecte uma vez e o treino feito entra sozinho no app, sem exportar arquivo —
                      inclusive quem tem Garmin ou Zepp mandando para o Strava. Só o resumo entra
                      (distância, tempo, pace e FC), sem mapa. Seu treinador vê o resumo dos seus
                      treinos; nenhum outro aluno vê.
                    </p>
                    <div className="actions" style={{ marginTop: 12 }}>
                      <button type="button" className="btn primary" disabled={stravaBusy} onClick={() => void connectStrava()}>
                        {stravaBusy ? "Abrindo o Strava..." : "Conectar Strava"}
                      </button>
                    </div>
                    <p className="muted" style={{ marginTop: 8 }}>
                      Na tela do Strava, deixe marcada a permissão de ler suas atividades
                      (incluindo as privadas). <a href="/privacidade">Como usamos esses dados</a>
                    </p>
                  </>
                )}
              </article>
              <article className="card" id="garmin-sync">
                <h2>⌚ Garmin</h2>
                {garminNotice && <p className="notice success" role="status" style={{ marginBottom: 12 }}>{garminNotice}</p>}
                {!garminStatus || garminStatus.setupMissing || garminStatus.configured === false ? (
                  <p className="muted">{garminStatus?.message || "⌚ Garmin em preparação: a conexão ainda não foi ativada. Assim que estiver pronta, o botão Conectar Garmin aparece aqui. Por enquanto, registre o treino como antes."}</p>
                ) : garminStatus.connected ? (
                  <>
                    <p className="muted">
                      <strong>Garmin conectado ✓</strong> Seus treinos feitos entram sozinhos no app
                      e, casando com o treino do dia, já marcam como feito. Depois é só completar
                      esforço e dor em <strong>Como foi o treino?</strong>
                    </p>
                    {!!garminStatus.activities.length && (
                      <div className="list" style={{ marginTop: 10 }}>
                        {garminStatus.activities.slice(0, 5).map((activity) => {
                          const linkCandidates = activity.matchKind === "avulso" || activity.matchKind === "excluido"
                            ? manualLinkCandidateIds(activity.localDate, studentWeekWorkouts.map((workout) => ({
                              id: workout.id,
                              scheduledOn: workout.scheduledOn,
                              weekday: workout.weekday,
                              plannedKm: workoutTotalKm(workout),
                              status: workout.status === "pendente" ? "pending" : workout.status,
                              hasFeedback: hasPostedFeedback(workout),
                            })))
                            : [];
                          const chosenWorkoutId = garminLinkChoice[activity.id] || linkCandidates[0] || "";
                          return (
                          <div className="row" key={activity.id}>
                            <div>
                              <h3>{activity.localDate.slice(8, 10)}/{activity.localDate.slice(5, 7)} · {String(activity.distanceKm).replace(".", ",")} km</h3>
                              <p className="muted">
                                {isMismatchedLink(activity.localDate, activity.workoutScheduledOn) ? "Vinculada a treino de outro dia" : garminMatchLabel(activity.matchKind)}
                                {activity.avgHeartRate ? ` · FC média ${Math.round(activity.avgHeartRate)} bpm` : ""}
                              </p>
                              {(activity.matchKind === "avulso" || activity.matchKind === "excluido") && !!linkCandidates.length && (
                                <div className="actions" style={{ marginTop: 8, alignItems: "center" }}>
                                  <select
                                    aria-label="Treino da planilha para vincular"
                                    value={chosenWorkoutId}
                                    onChange={(e) => setGarminLinkChoice((current) => ({ ...current, [activity.id]: e.target.value }))}
                                  >
                                    {linkCandidates.map((workoutId) => {
                                      const workout = studentWeekWorkouts.find((item) => item.id === workoutId);
                                      return workout ? (
                                        <option key={workout.id} value={workout.id}>
                                          {workoutDayLabel(workout)} — {workout.title} · {formatWorkoutKmBR(workoutTotalKm(workout))}
                                        </option>
                                      ) : null;
                                    })}
                                  </select>
                                  <button type="button" className="btn small" disabled={garminBusy || !chosenWorkoutId}
                                    onClick={() => void linkGarminActivity(activity.id, chosenWorkoutId)}>
                                    Vincular a este treino
                                  </button>
                                </div>
                              )}
                              {activity.matchKind === "avulso" && renderAvulsaFeedback("garmin", activity)}
                              {activity.matchKind === "avulso" && renderCoachCommentBlock({ kind: "activity", source: "garmin", activityId: activity.id })}
                              {renderUnlinkButton("garmin", activity)}
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    )}
                    {garminStatus.exportSetupMissing ? (
                      <p className="muted" style={{ marginTop: 12 }}>{garminStatus.exportMessage}</p>
                    ) : garminStatus.canExport ? (
                      <>
                        <p className="muted" style={{ marginTop: 12 }}>
                          Envie os treinos publicados de hoje até 14 dias para o calendário
                          do Garmin e siga os blocos no relógio. Reenviar atualiza sem duplicar.
                        </p>
                        <div className="actions" style={{ marginTop: 8 }}>
                          <button type="button" className="btn primary" disabled={garminBusy} onClick={() => void exportGarmin()}>
                            {garminBusy ? "Enviando..." : "Enviar treinos para o Garmin"}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="muted" style={{ marginTop: 12 }}>
                          Para os treinos da planilha irem para o relógio, falta autorizar a
                          permissão de treinos no Garmin. Reconecte e deixe marcadas as
                          permissões de <strong>atividades</strong> e de <strong>treinos</strong>.
                          Os treinos feitos continuam entrando normalmente.
                        </p>
                        <div className="actions" style={{ marginTop: 8 }}>
                          <button type="button" className="btn primary" disabled={garminBusy} onClick={() => void connectGarmin()}>
                            {garminBusy ? "Abrindo o Garmin..." : "Reconectar Garmin para autorizar treinos"}
                          </button>
                        </div>
                      </>
                    )}
                    {!!garminExportResults.length && (
                      <div className="list" style={{ marginTop: 10 }}>
                        {garminExportResults.map((result) => (
                          <div className="row" key={`${result.workoutId}-${result.status}`}>
                            <p className="muted" style={{ margin: 0 }}>{garminExportResultLabel(result)}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="actions" style={{ marginTop: 12 }}>
                      <button type="button" className="btn small" disabled={garminBusy} onClick={() => void disconnectGarmin()}>
                        Desconectar Garmin
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="muted">
                      Tem relógio Garmin? Conecte uma vez e o treino feito entra sozinho no app,
                      sem exportar arquivo — e os treinos da planilha podem ir para o relógio.
                      Só o resumo entra (distância, tempo, pace, FC e parciais por km), sem mapa.
                      Seu treinador vê o resumo dos seus treinos; nenhum outro aluno vê.
                    </p>
                    <div className="actions" style={{ marginTop: 12 }}>
                      <button type="button" className="btn primary" disabled={garminBusy} onClick={() => void connectGarmin()}>
                        {garminBusy ? "Abrindo o Garmin..." : "Conectar Garmin"}
                      </button>
                    </div>
                    <p className="muted" style={{ marginTop: 8 }}>
                      Na tela do Garmin Connect, deixe marcadas as permissões de compartilhar
                      atividades e de treinos. <a href="/privacidade">Como usamos esses dados</a>
                    </p>
                  </>
                )}
              </article>
              <article className="card" id="polar-sync">
                <h2>❤️ Polar</h2>
                {polarNotice && <p className="notice success" role="status" style={{ marginBottom: 12 }}>{polarNotice}</p>}
                {!polarStatus || polarStatus.setupMissing || polarStatus.configured === false ? (
                  <p className="muted">{polarStatus?.message || "❤️ Polar em preparação: a conexão ainda não foi ativada. Assim que estiver pronta, o botão Conectar Polar aparece aqui. Por enquanto, registre o treino como antes."}</p>
                ) : polarStatus.connected ? (
                  <>
                    <p className="muted">
                      <strong>Polar conectado ✓</strong> Seus treinos feitos entram sozinhos no app
                      e, casando com o treino do dia, já marcam como feito. Depois é só completar
                      esforço e dor em <strong>Como foi o treino?</strong>
                    </p>
                    <p className="muted" style={{ marginTop: 6 }}>
                      A planilha não vai para o relógio Polar: a Polar ainda não libera esse
                      envio para aplicativos como o nosso. O treino feito, sim, entra sozinho.
                    </p>
                    {!!polarStatus.activities.length && (
                      <div className="list" style={{ marginTop: 10 }}>
                        {polarStatus.activities.slice(0, 5).map((activity) => {
                          const linkCandidates = activity.matchKind === "avulso" || activity.matchKind === "excluido"
                            ? manualLinkCandidateIds(activity.localDate, studentWeekWorkouts.map((workout) => ({
                              id: workout.id,
                              scheduledOn: workout.scheduledOn,
                              weekday: workout.weekday,
                              plannedKm: workoutTotalKm(workout),
                              status: workout.status === "pendente" ? "pending" : workout.status,
                              hasFeedback: hasPostedFeedback(workout),
                            })))
                            : [];
                          const chosenWorkoutId = polarLinkChoice[activity.id] || linkCandidates[0] || "";
                          return (
                          <div className="row" key={activity.id}>
                            <div>
                              <h3>{activity.localDate.slice(8, 10)}/{activity.localDate.slice(5, 7)} · {String(activity.distanceKm).replace(".", ",")} km</h3>
                              <p className="muted">
                                {isMismatchedLink(activity.localDate, activity.workoutScheduledOn) ? "Vinculada a treino de outro dia" : polarMatchLabel(activity.matchKind)}
                                {activity.avgHeartRate ? ` · FC média ${Math.round(activity.avgHeartRate)} bpm` : ""}
                              </p>
                              {(activity.matchKind === "avulso" || activity.matchKind === "excluido") && !!linkCandidates.length && (
                                <div className="actions" style={{ marginTop: 8, alignItems: "center" }}>
                                  <select
                                    aria-label="Treino da planilha para vincular"
                                    value={chosenWorkoutId}
                                    onChange={(e) => setPolarLinkChoice((current) => ({ ...current, [activity.id]: e.target.value }))}
                                  >
                                    {linkCandidates.map((workoutId) => {
                                      const workout = studentWeekWorkouts.find((item) => item.id === workoutId);
                                      return workout ? (
                                        <option key={workout.id} value={workout.id}>
                                          {workoutDayLabel(workout)} — {workout.title} · {formatWorkoutKmBR(workoutTotalKm(workout))}
                                        </option>
                                      ) : null;
                                    })}
                                  </select>
                                  <button type="button" className="btn small" disabled={polarBusy || !chosenWorkoutId}
                                    onClick={() => void linkPolarActivity(activity.id, chosenWorkoutId)}>
                                    Vincular a este treino
                                  </button>
                                </div>
                              )}
                              {activity.matchKind === "avulso" && !linkCandidates.length && (
                                <p className="muted" style={{ marginTop: 6 }}>
                                  Se o treinador publicar treino nesse dia depois, toque em
                                  <strong> Buscar últimos 7 dias</strong> que ela casa sozinha.
                                </p>
                              )}
                              {activity.matchKind === "avulso" && renderAvulsaFeedback("polar", activity)}
                              {activity.matchKind === "avulso" && renderCoachCommentBlock({ kind: "activity", source: "polar", activityId: activity.id })}
                              {renderUnlinkButton("polar", activity)}
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="actions" style={{ marginTop: 12 }}>
                      <button type="button" className="btn small" disabled={polarBusy}
                        onClick={() => { setPolarBusy(true); void syncPolar().finally(() => setPolarBusy(false)); }}>
                        Buscar últimos 7 dias
                      </button>
                      <button type="button" className="btn small" disabled={polarBusy} onClick={() => void disconnectPolar()}>
                        Desconectar Polar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="muted">
                      Tem relógio Polar? Conecte uma vez e o treino feito entra sozinho no app,
                      sem exportar arquivo. Só o resumo entra (distância, tempo, pace, FC e
                      parciais por km), sem mapa nem trajeto. Seu treinador vê o resumo dos seus
                      treinos; nenhum outro aluno vê. A planilha não vai para o relógio Polar,
                      porque a Polar ainda não libera esse envio.
                    </p>
                    <div className="actions" style={{ marginTop: 12 }}>
                      <button type="button" className="btn primary" disabled={polarBusy} onClick={() => void connectPolar()}>
                        {polarBusy ? "Abrindo o Polar..." : "Conectar Polar"}
                      </button>
                    </div>
                    <p className="muted" style={{ marginTop: 8 }}>
                      Na tela do Polar, entre com sua conta Polar Flow e autorize a leitura dos
                      seus treinos. <a href="/privacidade">Como usamos esses dados</a>
                    </p>
                  </>
                )}
              </article>
              <article className="card" id="como-foi-treino">
                <h2>Como foi o treino?</h2>
                {feedbackSuccess && (
                  <div className="notice success" id="feedback-postado" role="status" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
                    <strong>{feedbackSuccess}</strong>
                    <button type="button" className="btn small" onClick={() => setFeedbackSuccess("")}>Fechar</button>
                  </div>
                )}
                {error && <p className="notice error" role="alert" style={{ marginBottom: 14 }}>{error}</p>}
                <form className="form" onSubmit={submitFeedback}>
                  <label>Treino
                    <select value={feedback.workoutId} onChange={(e) => {
                      const chosen = studentFeedbackWorkouts.find((item) => item.id === e.target.value);
                      if (chosen) { setFeedback(feedbackFormFromWorkout(chosen)); setFeedbackSent(false); }
                      else updateFeedback({ workoutId: e.target.value });
                    }}>
                      <option value="">Treino pendente de hoje ou de dia passado</option>
                      {studentFeedbackWorkouts.map((workout) => (
                        <option key={workout.id} value={workout.id}>
                          {workoutDayLabel(workout)}
                          {workout.scheduledOn && !studentWeekWorkouts.some((item) => item.id === workout.id)
                            ? " (ainda dá para registrar)"
                            : ""} — {workout.title}
                          {workout.status !== "pendente" ? (workout.effort ? ` (${statusLabel[workout.status].toLowerCase()}, esforço ${workout.effort}/10)` : ` (${statusLabel[workout.status].toLowerCase()}, falta esforço)`) : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>Resultado
                    <select value={feedback.status} onChange={(e) => updateFeedback({ status: e.target.value as WorkoutStatus })}>
                      <option value="feito">Feito</option><option value="adaptado">Adaptado</option><option value="nao-feito">Não feito</option>
                    </select>
                  </label>
                  <label>Importar do relógio (Zepp ou Garmin)
                    <input
                      type="file"
                      accept=".gpx,.tcx,.fit"
                      onChange={(e) => { void handleWatchFile(e.target.files?.[0]); e.target.value = ""; }}
                    />
                  </label>
                  <p className="muted">
                    Exporta o treino feito e escolhe o arquivo aqui que distância, pace e FC preenchem sozinhos.
                    No <strong>Zepp</strong>: abra o treino → Compartilhar/Exportar → GPX.
                    No <strong>Garmin Connect</strong>: abra a atividade → Exportar (GPX, TCX ou FIT).
                  </p>
                  <div className="form-row">
                    <label>Distância real (km)<input inputMode="decimal" placeholder="8,2" value={feedback.actualKm} onChange={(e) => updateFeedback({ actualKm: e.target.value })} /></label>
                    <label>Pace médio<input placeholder="5'12/km" value={feedback.pace} onChange={(e) => updateFeedback({ pace: e.target.value })} /></label>
                  </div>
                  <label>Esforço percebido: {feedback.effort}/10
                    <input type="range" min="1" max="10" value={feedback.effort} onChange={(e) => updateFeedback({ effort: Number(e.target.value) })} />
                  </label>
                  <label>Dor ou desconforto<input placeholder="Ex.: joelho direito leve" value={feedback.pain} onChange={(e) => updateFeedback({ pain: e.target.value })} /></label>
                  <label>Comentário<textarea placeholder="Conta como foi, o que sentiu e se precisou adaptar." value={feedback.comment} onChange={(e) => updateFeedback({ comment: e.target.value })} /></label>
                  <button className="btn primary" disabled={feedbackBusy || feedbackSent}>
                    {feedbackBusy ? "Enviando…" : feedbackSent ? "Feedback enviado ✓" : hasPostedFeedback(studentFeedbackWorkouts.find((item) => item.id === feedback.workoutId) || studentFeedbackWorkouts.find((item) => item.status === "pendente") || { status: "pendente" as WorkoutStatus }) ? "Atualizar feedback" : "Enviar feedback ao treinador"}
                  </button>
                </form>
              </article>
            </section>
          )}

          {view === "evolucao" && (role === "student" || role === "paused") && currentStudent && (
            <section className="grid" aria-labelledby="titulo-evolucao">
              <article className="card">
                <h2 id="titulo-evolucao">Minha evolução</h2>
                <p className="muted">
                  Seu pace médio e sua distância dos treinos registrados. Alterne entre
                  <strong> Por treino</strong>, <strong>Semana</strong> e <strong>Mês</strong>.
                  Adesão atual: <strong>{adherence(currentStudent)}%</strong> da planilha cumprida.
                </p>
                {!!currentStudent.targets.length && (
                  <>
                    <h3>Metas por distância</h3>
                    <div className="list">
                      {currentStudent.targets.map((target) => (
                        <div className="row" key={target.distance}><span>{target.distance}</span><strong>{target.pace}/km</strong></div>
                      ))}
                    </div>
                  </>
                )}
              </article>
              <EvolutionCharts student={currentStudent} workouts={workouts} />
              {((stravaStatus?.activities.some((activity) => activity.matchKind === "avulso")) ||
                (garminStatus?.activities.some((activity) => activity.matchKind === "avulso")) ||
                (polarStatus?.activities.some((activity) => activity.matchKind === "avulso"))) && (
                <article className="card">
                  <h3>🏁 Corridas avulsas (provas e fora da planilha)</h3>
                  <p className="muted">Corridas fora dos dias de treino planejado: ficam na sua evolução, sem mexer no ranking. Complete esforço e dor para o treinador acompanhar.</p>
                  <div className="list">
                    {(["strava", "garmin", "polar"] as const).flatMap((source) =>
                      ((source === "strava" ? stravaStatus : source === "polar" ? polarStatus : garminStatus)?.activities || [])
                        .filter((activity) => activity.matchKind === "avulso")
                        .map((activity) => (
                          <div className="row" key={`${source}-${activity.id}`}>
                            <div>
                              <h3>{source === "strava" ? "🏃 Strava" : source === "polar" ? "❤️ Polar" : "⌚ Garmin"} · {activity.localDate.slice(8, 10)}/{activity.localDate.slice(5, 7)} · {String(activity.distanceKm).replace(".", ",")} km</h3>
                              {activity.avgHeartRate ? <p className="muted">FC média {Math.round(activity.avgHeartRate)} bpm</p> : null}
                              {renderAvulsaFeedback(source, activity)}
                              {renderCoachCommentBlock({ kind: "activity", source, activityId: activity.id })}
                            </div>
                          </div>
                        )))}
                  </div>
                </article>
              )}
            </section>
          )}

          {view === "provas" && (role === "student" || role === "paused") && currentStudent && (
            <section className="grid two" aria-labelledby="titulo-provas">
              <article className="card">
                <h2 id="titulo-provas">Minhas provas</h2>
                <p className="muted">
                  Coloque aqui as provas que você vai fazer. Seu treinador vê esta lista e monta
                  seus treinos mirando a sua <strong>prova principal</strong>: na semana dela os
                  treinos ficam leves para você chegar descansado no dia.
                </p>
                {racesAvailable === false ? (
                  <p className="notice" role="status">
                    <strong>Provas ainda não ativadas.</strong> O treinador está ligando esse recurso;
                    tente de novo em instantes.
                    {" "}<button type="button" className="btn small" onClick={() => void loadRaces()}>Tentar de novo</button>
                  </p>
                ) : currentTargetRace ? (
                  <p className="notice success" role="status">
                    🎯 <strong>{raceTargetLabel(currentTargetRace)}</strong>
                    <br />
                    <span className="muted">
                      Contagem regressiva: {raceCountdownLabel(currentTargetRace.raceDate)} para a sua prova alvo.
                      {currentTargetRace.goalTime ? ` Tempo alvo: ${currentTargetRace.goalTime}${goalPaceLabel(currentTargetRace) ? ` (${goalPaceLabel(currentTargetRace)})` : ""}.` : ""}
                    </span>
                  </p>
                ) : (
                  <p className="muted">Nenhuma prova futura cadastrada ainda. Adicione a primeira no formulário ao lado.</p>
                )}
                {!!currentStudentRaces.length && (
                  <div className="list" style={{ marginTop: 12 }}>
                    {currentStudentRaces.map((race) => (
                      <RaceRow key={race.id} race={race} isTarget={race.id === currentTargetRace?.id}
                        onEdit={editRace} onDelete={(item) => void deleteRace(item)} busy={raceBusy} />
                    ))}
                  </div>
                )}
              </article>
              <article className="card">
                <h2>{editingRaceId ? "Editar prova" : "Adicionar prova"}</h2>
                <form className="form" id="formulario-prova" onSubmit={(event) => void saveRace(event, currentStudent)}>
                  <RaceFields form={raceForm} onChange={setRaceForm} />
                  <div className="actions">
                    <button className="btn primary" disabled={raceBusy}>{raceBusy ? "Salvando..." : editingRaceId ? "Salvar prova" : "Adicionar prova"}</button>
                    {editingRaceId && (
                      <button type="button" className="btn" onClick={() => { setEditingRaceId(null); setRaceForm(emptyRaceForm); }}>Cancelar edição</button>
                    )}
                  </div>
                </form>
              </article>
            </section>
          )}

          {view === "ficha" && (role === "student" || role === "paused") && currentStudent && (
            <section className="card" aria-labelledby="titulo-ficha">
              <h2 id="titulo-ficha">Minha ficha de saúde</h2>
              <p className="muted">
                Esses dados ajudam seu treinador a montar treinos seguros para você.
                Só você e ele veem — não aparecem para outros alunos nem no ranking.
                Todos os campos são opcionais e você pode atualizar quando quiser.
              </p>
              {healthSummary(currentStudent) && <p>Resumo atual: <strong>{healthSummary(currentStudent)}</strong></p>}
              {currentStudent.birthDate && birthdayLabel(currentStudent.birthDate, todayInSaoPaulo()) && (
                <p>{birthdayLabel(currentStudent.birthDate, todayInSaoPaulo())}</p>
              )}
              <form className="form" onSubmit={saveMyHealth}>
                <HealthFields form={healthForm} onChange={setHealthForm} />
                <button className="btn primary" disabled={busy}>{busy ? "Salvando..." : "Salvar minha ficha"}</button>
              </form>
              <hr style={{ borderColor: "var(--border)", margin: "22px 0" }} />
              <h3>Trocar minha senha</h3>
              {provisionalPassword && (
                <p className="notice" role="status">Você está com a senha provisória criada pelo treinador. Troque agora para uma senha só sua.</p>
              )}
              {myPasswordNotice && (
                <p className={myPasswordNotice.ok ? "notice success" : "notice error"} role="status">{myPasswordNotice.text}</p>
              )}
              <form className="form" onSubmit={changeMyPassword}>
                <label>Senha atual
                  <input type="password" required autoComplete="current-password" value={myPasswordForm.current} onChange={(e) => setMyPasswordForm({ ...myPasswordForm, current: e.target.value })} />
                </label>
                <label>Nova senha (mínimo 8 caracteres)
                  <input type="password" required autoComplete="new-password" value={myPasswordForm.next} onChange={(e) => setMyPasswordForm({ ...myPasswordForm, next: e.target.value })} />
                </label>
                <label>Repita a nova senha
                  <input type="password" required autoComplete="new-password" value={myPasswordForm.confirm} onChange={(e) => setMyPasswordForm({ ...myPasswordForm, confirm: e.target.value })} />
                </label>
                <button className="btn primary" disabled={myPasswordBusy}>{myPasswordBusy ? "Trocando..." : "Trocar minha senha"}</button>
              </form>
            </section>
          )}

          {view === "consultas" && (role === "coach" || role === "student" || role === "visitor") && (
            <section className="grid" aria-labelledby="titulo-consultas">
              <article className="card">
                <h2 id="titulo-consultas">Consultas com desconto</h2>
                <p className="muted">
                  Parcerias da YesPlay Runners para cuidar do corpo além do treino.
                  Toque em <strong>Marcar pelo WhatsApp</strong> e fale direto com a
                  profissional — o desconto é para alunos YesPlay e o valor ela
                  define na marcação.
                </p>
                {partnerNotice && <p className="notice success" role="status">{partnerNotice}</p>}
                {partnerError && <p className="notice error" role="alert">{partnerError}</p>}
                {role === "visitor" ? (
                  <p className="notice" role="status">
                    <strong>Demonstração:</strong> cartões fictícios, sem telefone real.
                  </p>
                ) : partnersAvailable === false ? (
                  <p className="notice" role="status">
                    <strong>Consultas ainda não ativadas.</strong>{" "}
                    {role === "coach"
                      ? "Execute o SQL yesplay-consultas-parcerias.sql no Supabase para ligar as parcerias."
                      : "O treinador está ligando esse recurso; tente de novo em instantes."}
                    {" "}<button type="button" className="btn small" onClick={() => void loadPartners()}>Tentar de novo</button>
                  </p>
                ) : null}
                <div className="grid two" style={{ marginTop: 14 }}>
                  {(role === "visitor" ? demoPartners : partners).map((partner) => {
                    const link = role === "visitor" ? "" : partnerWhatsappLink(partner);
                    return (
                      <article className="card" key={partner.id}>
                        <p className="workout-day">{partner.specialty}</p>
                        <h3>{partner.name}</h3>
                        <p><span className="pill pago">{partnerDiscountLabel(partner)}</span></p>
                        {link ? (
                          <a className="btn primary" href={link} target="_blank" rel="noreferrer">
                            Marcar pelo WhatsApp
                          </a>
                        ) : (
                          <button type="button" className="btn" disabled>Marcar pelo WhatsApp</button>
                        )}
                        {role === "coach" && (
                          <div className="actions" style={{ marginTop: 10 }}>
                            <button type="button" className="btn small blue" disabled={partnerBusy} onClick={() => editPartner(partner)}>
                              Editar parceria
                            </button>
                            {deletePartnerId === partner.id ? (
                              <>
                                <button type="button" className="btn small danger" disabled={partnerBusy} onClick={() => void deletePartner(partner)}>
                                  Confirmar, remover
                                </button>
                                <button type="button" className="btn small" disabled={partnerBusy} onClick={() => setDeletePartnerId(null)}>
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <button type="button" className="btn small" disabled={partnerBusy} onClick={() => setDeletePartnerId(partner.id)}>
                                Remover
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
                {role !== "visitor" && partnersAvailable && !partners.length && (
                  <p className="muted" style={{ marginTop: 12 }}>Nenhuma parceria cadastrada ainda.</p>
                )}
              </article>
              {role === "coach" && (
                <article className="card">
                  <h2>{editingPartnerId ? "Editar parceria" : "Adicionar parceria"}</h2>
                  <p className="muted">
                    Nome, especialidade e WhatsApp de marcação aparecem para os alunos.
                    O desconto é opcional: quem define o valor é a própria profissional
                    na marcação; preencha só se um dia combinarem um valor fixo.
                  </p>
                  <form className="form" id="formulario-parceria" onSubmit={(event) => void savePartner(event)}>
                    <label>Nome da profissional
                      <input required value={partnerForm.name} onChange={(event) => setPartnerForm({ ...partnerForm, name: event.target.value })} />
                    </label>
                    <label>Especialidade
                      <input required value={partnerForm.specialty} onChange={(event) => setPartnerForm({ ...partnerForm, specialty: event.target.value })} placeholder="Ex.: Nutricionista, Fisioterapia" />
                    </label>
                    <label>WhatsApp de marcação (com DDD)
                      <input required value={partnerForm.whatsapp} onChange={(event) => setPartnerForm({ ...partnerForm, whatsapp: event.target.value })} placeholder="Ex.: 51 98111-1801" autoComplete="tel" />
                    </label>
                    <label>Desconto combinado (opcional)
                      <input value={partnerForm.discount} onChange={(event) => setPartnerForm({ ...partnerForm, discount: event.target.value })} placeholder="Ex.: 15% na consulta — deixe vazio se a profissional define" />
                    </label>
                    <div className="actions">
                      <button className="btn primary" disabled={partnerBusy}>
                        {partnerBusy ? "Salvando..." : editingPartnerId ? "Salvar parceria" : "Adicionar parceria"}
                      </button>
                      {editingPartnerId && (
                        <button type="button" className="btn" disabled={partnerBusy} onClick={() => { setEditingPartnerId(null); setPartnerForm(emptyPartnerForm); }}>
                          Cancelar edição
                        </button>
                      )}
                    </div>
                  </form>
                </article>
              )}
            </section>
          )}

          {view === "ranking" && role !== "blocked" && role !== "paused" && (
            <section className="card" aria-labelledby="titulo-ranking">
              <h2 id="titulo-ranking">Ranking YesPlay Runners</h2>
              <p className="muted">Todos juntos, por treinos realizados em {rankingMonthLabel}. O ranking zera todo mês. Feito e adaptado contam igual: quem adaptou não deixou de treinar. Sequência desempata.</p>
              <div className="list">
                {(role === "student" && serverRanking
                  ? serverRanking.map((row) => ({
                      key: `${row.position}-${row.name}`,
                      position: row.position,
                      name: row.isSelf ? `${row.name} (você)` : row.name,
                      streak: row.streak,
                      completedWorkouts: row.completedWorkouts,
                    }))
                  : ranking.map((student) => ({
                      key: student.id,
                      position: student.position,
                      name: student.name,
                      streak: student.streak,
                      completedWorkouts: student.completedWorkouts,
                    }))
                ).map((row) => (
                  <div className="row" key={row.key}>
                    <span className="rank-number">{row.position}º</span>
                    <div style={{ flex: 1 }}>
                      <h3>{row.name}</h3>
                      <p className="muted">sequência de {row.streak}</p>
                    </div>
                    <strong>{completedWorkoutsLabel(row.completedWorkouts)}</strong>
                  </div>
                ))}
                {role === "student" && rankingLoading && !serverRanking && (
                  <p className="muted">Carregando a lista completa…</p>
                )}
                {!ranking.length && !serverRanking?.length && <p className="muted">Nenhum aluno no ranking ainda.</p>}
              </div>
            </section>
          )}

          {view === "pagamento" && currentStudent && (
            <section className="grid two" aria-labelledby="titulo-pagamento">
              <article className="card">
                <p className="workout-day">{role === "blocked" ? "Acesso bloqueado" : role === "paused" ? "Conta pausada" : "Mensalidade"}</p>
                <h2 id="titulo-pagamento">{formatBRL(studentFee(currentStudent))} via Pix</h2>
                <p className="muted">
                  {role === "paused"
                    ? "Sua conta está pausada pelo treinador: sem mensalidade enquanto estiver pausado, e seus treinos antigos e sua evolução estão guardados. Quando voltar, a mensalidade só nasce no mês seguinte à reativação. Fale com ele em Mensagens para combinar a volta."
                    : role === "blocked" && currentStudent.manualBlock
                      ? "Seu acesso foi bloqueado pelo treinador. Fale com ele no WhatsApp para liberar."
                      : !billingActive
                        ? `Sua mensalidade começa em ${billingStartLabel(billingSettings)}, com vencimento dia ${myBillingSettings.dueDay}. Até lá, nada a pagar: seus treinos seguem liberados e o Pix do mês aparece aqui quando a cobrança começar.`
                        : role === "blocked"
                          ? `Sua mensalidade venceu em ${formatBillingDayMonth(myBillingSchedule.due)} e o acesso foi bloqueado em ${formatBillingDayMonth(myBillingSchedule.block)}. Gere o Pix do mês, pague e toque em “Já paguei, avisar o treinador”: ele confere na conta e libera seus treinos, evolução e ranking.`
                          : `Sua mensalidade vence dia ${myBillingSettings.dueDay} (${formatBillingDayMonth(myBillingSchedule.due)} neste ciclo). Avisamos no vencimento e aos 10 dias de atraso (${formatBillingDayMonth(myBillingSchedule.overdue10)}); o bloqueio acontece em ${formatBillingDayMonth(myBillingSchedule.block)}. Quem já pagou não recebe aviso.`}
                </p>
                <p><span className={`pill ${currentStudent.manualBlock ? "bloqueado" : billingActive ? currentStudent.paymentStatus : "pendente"}`}>{paymentPillLabel(currentStudent, billingSettings, billingActive)}</span></p>
                <div className="actions">
                  {billingActive && role !== "paused" && !isBillingExemptForMonth(currentStudent, myBillingCycle.referenceMonth) && (
                    <button className="btn primary" disabled={busy} onClick={() => createPix(currentStudent)}>Gerar Pix do mês</button>
                  )}
                  <button className="btn blue" disabled={busy} onClick={() => sendWhatsApp(currentStudent,
                    `Olá! Preciso do Pix da mensalidade YesPlay Runners de ${formatBRL(studentFee(currentStudent))} para liberar meu acesso.`)}>
                    Pedir ajuda no WhatsApp
                  </button>
                  {!configured && role === "blocked" && (
                    <button className="btn" onClick={simulatePayment}>Simular pagamento confirmado (demo)</button>
                  )}
                </div>
                {billingActive && pixCharge && pixCharge.studentId === currentStudent.id && (
                  <PixChargeCard
                    charge={pixCharge}
                    onCopy={copyText}
                    onNotifyPaid={() => notifyPayment(currentStudent)}
                    notifyBusy={busy}
                    notified={paidNoticeKey === `${currentStudent.id}-${myBillingCycle.referenceMonth}`}
                  />
                )}
              </article>
              <article className="card">
                <h2>Como funciona</h2>
                <div className="list">
                  {[
                    `${formatBillingDayMonth(myBillingSchedule.reminder)}: lembrete no WhatsApp`,
                    `${formatBillingDayMonth(myBillingSchedule.due)}: vencimento`,
                    `${formatBillingDayMonth(myBillingSchedule.overdue3)} e ${formatBillingDayMonth(myBillingSchedule.overdue7)}: avisos de atraso`,
                    `${formatBillingDayMonth(myBillingSchedule.lastWarning)}: último aviso`,
                    `${formatBillingDayMonth(myBillingSchedule.block)}: bloqueio até pagar`,
                  ].map((item) => (
                    <div className="row" key={item}><span>{item}</span></div>
                  ))}
                </div>
                <p className="muted">
                  {billingActive
                    ? "O Pix vai direto para a chave do treinador, sem taxa. Depois de pagar, toque em “Já paguei, avisar o treinador”: ele confere na conta, marca como pago e libera seu acesso."
                    : `A cobrança fica ativa a partir de ${formatBillingDate(billingSettings.billingStartDate)}. O primeiro vencimento é ${formatBillingDate(myBillingCycle.dueDate)}; antes disso, nenhum Pix é gerado.`}
                </p>
              </article>
            </section>
          )}
        </>
      )}

      <footer className="footer">
        YesPlay Runners · PWA instalável · {configured ? "dados no Supabase quando o login é usado" : "demonstração local com dados fictícios"}
      </footer>
    </main>
  );
}
