-- 040: "Frequently bought together" on the product page (bug #16).
-- For one product, the other pieces most often paid for in the same checkout.
-- Public (anyone can see the product page), so it returns only product ids and
-- how many purchases they shared: never who bought them, when, or for how much.
-- Only pieces that are on sale now (live, maker published) are returned.
begin;

create or replace function public.baksa_bought_together(_product uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('productId', t.product_id, 'together', t.n) order by t.n desc, t.product_id), '[]'::jsonb)
  from (
    select o2.product_id, count(distinct o2.checkout_id)::int n
    from public.orders o1
    join public.checkouts c on c.id = o1.checkout_id and c.payment_status = 'paid'
    join public.orders o2 on o2.checkout_id = o1.checkout_id and o2.product_id <> o1.product_id
    join public.products p on p.id = o2.product_id and p.status = 'live'
    join public.makers m on m.id = p.maker_id and m.published
    where o1.product_id = _product
    group by o2.product_id
    order by n desc, o2.product_id
    limit 3
  ) t;
$$;
revoke all on function public.baksa_bought_together(uuid) from public;
grant execute on function public.baksa_bought_together(uuid) to anon, authenticated;

commit;
