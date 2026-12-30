-- A request can be cancelled. (In its own file: a new value can only be used after it is saved.)
alter type public.request_status add value 'cancelled';
