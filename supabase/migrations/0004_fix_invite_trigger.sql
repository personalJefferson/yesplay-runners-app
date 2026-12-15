-- O aceite do convite precisa rodar depois da criação do perfil
drop trigger if exists on_auth_user_accept_invite on auth.users;
drop trigger if exists on_auth_user_created_accept_invite on auth.users;
create trigger on_auth_user_created_accept_invite
after insert on auth.users
for each row execute function public.accept_invite_from_signup();
