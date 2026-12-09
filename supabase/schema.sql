create table if not exists public.products (
    id text primary key,
    name text not null,
    description text not null default '',
    price numeric(12, 2) not null check (price > 0 and price <= 999999.99),
    stock integer not null default 0 check (stock >= 0),
    category_name text not null default 'Other',
    category_id text,
    image text not null default '',
    active boolean not null default true,
    updated_at timestamptz not null default now()
);

create table if not exists public.orders (
    id uuid primary key default gen_random_uuid(),
    reference text not null unique,
    status text not null default 'pending'
        check (status in ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
    currency text not null default 'usd' check (currency = 'usd'),
    subtotal_amount integer not null default 0 check (subtotal_amount >= 0),
    shipping_amount integer not null default 0 check (shipping_amount >= 0),
    tax_amount integer not null default 0 check (tax_amount >= 0),
    total_amount integer not null default 0 check (total_amount >= 0),
    stripe_session_id text unique,
    customer_email text,
    customer_name text,
    customer_phone text,
    shipping_address jsonb,
    created_at timestamptz not null default now(),
    paid_at timestamptz
);

create table if not exists public.order_items (
    id bigint generated always as identity primary key,
    order_id uuid not null references public.orders(id) on delete cascade,
    product_id text not null references public.products(id) on delete restrict,
    product_name text not null,
    unit_amount integer not null check (unit_amount >= 0),
    quantity integer not null check (quantity between 1 and 10)
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists order_items_order_id_idx on public.order_items (order_id);

alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

revoke all on public.products, public.orders, public.order_items from anon, authenticated;
grant all on public.products, public.orders, public.order_items to service_role;
grant usage, select on sequence public.order_items_id_seq to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'product-images',
    'product-images',
    true,
    8388608,
    array['image/avif', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.reserve_order(p_items jsonb, p_currency text default 'usd')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_order_id uuid := gen_random_uuid();
    v_reference text := 'SS-' || upper(substr(replace(v_order_id::text, '-', ''), 1, 10));
    v_request record;
    v_product public.products%rowtype;
    v_quantity integer;
    v_unit_amount integer;
    v_line_amount integer;
    v_subtotal integer := 0;
    v_items jsonb := '[]'::jsonb;
begin
    if p_currency <> 'usd' then
        raise exception 'Unsupported currency';
    end if;
    if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
        raise exception 'Invalid order items';
    end if;
    if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 20 then
        raise exception 'Invalid order items';
    end if;

    for v_request in
        update public.orders
        set status = 'failed'
        where status = 'pending'
            and stripe_session_id is null
            and created_at < now() - interval '45 minutes'
        returning id
    loop
        update public.products p
        set stock = p.stock + oi.quantity, updated_at = now()
        from public.order_items oi
        where oi.order_id = v_request.id and p.id = oi.product_id;
    end loop;

    insert into public.orders (id, reference, currency)
    values (v_order_id, v_reference, p_currency);

    for v_request in
        select value ->> 'productId' as product_id,
               sum((value ->> 'quantity')::integer)::integer as quantity
        from jsonb_array_elements(p_items)
        group by value ->> 'productId'
        order by value ->> 'productId'
    loop
        v_quantity := v_request.quantity;
        if v_request.product_id is null or length(v_request.product_id) > 120
            or v_quantity < 1 or v_quantity > 10 then
            raise exception 'Invalid product or quantity';
        end if;

        select * into v_product
        from public.products
        where id = v_request.product_id and active
        for update;

        if not found or v_product.stock < v_quantity then
            raise exception 'Product unavailable or insufficient stock';
        end if;

        v_unit_amount := round(v_product.price * 100)::integer;
        if v_unit_amount < 1 then
            raise exception 'Product price must be greater than zero';
        end if;
        v_line_amount := v_unit_amount * v_quantity;
        if v_subtotal + v_line_amount > 99999999 then
            raise exception 'Order total exceeds the supported checkout limit';
        end if;
        v_subtotal := v_subtotal + v_line_amount;

        update public.products
        set stock = stock - v_quantity, updated_at = now()
        where id = v_product.id;

        insert into public.order_items (
            order_id, product_id, product_name, unit_amount, quantity
        ) values (
            v_order_id, v_product.id, v_product.name, v_unit_amount, v_quantity
        );

        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'product_id', v_product.id,
            'name', v_product.name,
            'unit_amount', v_unit_amount,
            'quantity', v_quantity
        ));
    end loop;

    update public.orders
    set subtotal_amount = v_subtotal, total_amount = v_subtotal
    where id = v_order_id;

    return jsonb_build_object(
        'id', v_order_id,
        'reference', v_reference,
        'currency', p_currency,
        'subtotal_amount', v_subtotal,
        'items', v_items
    );
end;
$$;

create or replace function public.release_reserved_order(
    p_order_id uuid,
    p_session_id text,
    p_status text default 'cancelled'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_released uuid;
begin
    if p_status not in ('failed', 'cancelled') then
        raise exception 'Invalid release status';
    end if;

    update public.orders
    set status = p_status,
        stripe_session_id = coalesce(stripe_session_id, p_session_id)
    where id = p_order_id
        and status = 'pending'
        and (stripe_session_id is null or stripe_session_id = p_session_id)
    returning id into v_released;

    if v_released is null then
        return false;
    end if;

    update public.products p
    set stock = p.stock + oi.quantity, updated_at = now()
    from public.order_items oi
    where oi.order_id = v_released and p.id = oi.product_id;

    return true;
end;
$$;

create or replace function public.complete_reserved_order(
    p_order_id uuid,
    p_session_id text,
    p_customer_email text,
    p_customer_name text,
    p_customer_phone text,
    p_shipping_address jsonb,
    p_subtotal_amount integer,
    p_shipping_amount integer,
    p_tax_amount integer,
    p_total_amount integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_status text;
begin
    update public.orders
    set status = 'paid',
        customer_email = p_customer_email,
        customer_name = p_customer_name,
        customer_phone = p_customer_phone,
        shipping_address = p_shipping_address,
        stripe_session_id = p_session_id,
        subtotal_amount = p_subtotal_amount,
        shipping_amount = p_shipping_amount,
        tax_amount = p_tax_amount,
        total_amount = p_total_amount,
        paid_at = now()
    where id = p_order_id
        and (stripe_session_id is null or stripe_session_id = p_session_id)
        and status = 'pending'
        and p_subtotal_amount = subtotal_amount
        and p_subtotal_amount >= 0
        and p_shipping_amount >= 0
        and p_tax_amount >= 0
        and p_total_amount >= 0
        and p_total_amount = p_subtotal_amount + p_shipping_amount + p_tax_amount
        and p_total_amount <= 99999999
    returning status into v_status;

    if v_status = 'paid' then
        return true;
    end if;

    select status into v_status
    from public.orders
    where id = p_order_id and stripe_session_id = p_session_id;

    return v_status = 'paid';
end;
$$;

revoke all on function public.reserve_order(jsonb, text) from public, anon, authenticated;
revoke all on function public.release_reserved_order(uuid, text, text) from public, anon, authenticated;
revoke all on function public.complete_reserved_order(uuid, text, text, text, text, jsonb, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_order(jsonb, text) to service_role;
grant execute on function public.release_reserved_order(uuid, text, text) to service_role;
grant execute on function public.complete_reserved_order(uuid, text, text, text, text, jsonb, integer, integer, integer, integer) to service_role;
