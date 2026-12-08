-- ---------------------------------------------------------------------------
--  Fixes a constraint that would have rejected every combo sale.
--
--  The original check said a service line must have service_id set and BOTH
--  product_id and combo_id null. But a combo is expanded at billing time into
--  one service line per included service, each tagged with the combo it came
--  from - so those lines legitimately carry service_id AND combo_id together.
--  That tag is what lets a report tell "Haircut sold on its own" apart from
--  "Haircut sold inside the Groom Package".
--
--  Caught by the type checker before any real invoice existed.
-- ---------------------------------------------------------------------------

alter table invoice_item drop constraint if exists invoice_item_one_ref;

alter table invoice_item
  add constraint invoice_item_one_ref
  check (
       (item_type = 'service' and service_id is not null and product_id is null)
    or (item_type = 'product' and product_id is not null and service_id is null and combo_id is null)
    or (item_type = 'combo'   and combo_id   is not null)
  );
