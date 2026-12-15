-- Aluno pode criar notificação para o treinador ao enviar feedback
drop policy if exists "aluno cria notificação do feedback" on public.coach_notifications;
create policy "aluno cria notificação do feedback" on public.coach_notifications
for insert with check (student_id = public.current_student_id());
