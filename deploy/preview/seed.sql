BEGIN;
INSERT INTO businesses (id, name) VALUES ('10000000-0000-4000-8000-000000000002', 'Negocio de prueba');
INSERT INTO users (id, business_id, email, first_name, last_name, role)
VALUES ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','owner@payalert.test','owner','de prueba','owner');
INSERT INTO web_sso_identities (control_apps_user_id, payalert_user_id)
VALUES ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
INSERT INTO stores (id, business_id, name)
VALUES ('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Sucursal de prueba');
INSERT INTO transactions (id, business_id, store_id, type, amount, description, category, status, occurred_at)
VALUES ('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003',
        'income',1250,'QA Tester Hub - cobro confirmado','ventas','completed',now());
INSERT INTO expected_payments (id, business_id, store_id, amount, reference, status, expires_at, matched_transaction_id, match_score, matched_at)
VALUES ('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003',
        1250,'QA Tester Hub - cobro confirmado','MATCHED',now()+interval '15 minutes','10000000-0000-4000-8000-000000000005',100,now());
COMMIT;
