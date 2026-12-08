-- ---------------------------------------------------------------------------
--  Let the phone constraint admit an anonymised customer.
--
--  `^[6-9][0-9]{9}$` is the shape of a real Indian mobile number, so any
--  10-digit placeholder written over an erased customer would be
--  indistinguishable from one - and could collide with a real person's number
--  in another franchise, which is the opposite of erasure.
--
--  The anonymised form is therefore deliberately NOT a valid phone number.
--  Nothing can dial it, message it, or mistake it for a contact. It carries
--  the row's own id, which is a random uuid and says nothing about the person,
--  purely so the (franchise_id, phone) unique index still holds once many rows
--  have been erased.
--
--  The original number is not stored anywhere. This is one way.
-- ---------------------------------------------------------------------------

alter table customer
  drop constraint if exists customer_phone_format;

alter table customer
  add constraint customer_phone_format
  check (
    phone ~ '^[6-9][0-9]{9}$'
    or phone ~ '^ANON-[0-9a-f-]{36}$'
  );

comment on column customer.anonymised_at is
  'Identity severed at this time. One way: the original name, phone and gender are gone.';
