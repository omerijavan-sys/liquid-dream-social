-- Pay-to-view (locked) posts and messages are removed from Primegram. Stop any app version from creating new ones.
revoke execute on function public.ppv_create_post(text, numeric, text, text, text) from public, anon, authenticated;
revoke execute on function public.ppv_send_message(uuid, numeric, text, text, text) from public, anon, authenticated;
revoke execute on function public.ppv_check_new(numeric, text, text) from public, anon, authenticated;
