-- S18 (CR-014): đổi thời gian giao dịch là 1 lệnh có Idempotency-Key; kết quả kiểm bất biến chạy định kỳ / theo yêu cầu.
ALTER TABLE processed_client_events DROP CONSTRAINT processed_client_events_command_check;
ALTER TABLE processed_client_events ADD CONSTRAINT processed_client_events_command_check
  CHECK (command IN ('POST','CANCEL','REPLACE','TIME_CHANGE'));

-- Mỗi lần chạy bộ kiểm bất biến trên dữ liệu thật (mỗi đêm hoặc chủ cửa hàng bấm chạy).
CREATE TABLE invariant_runs (
  id uuid PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  trigger text NOT NULL CHECK (trigger IN ('NIGHTLY','MANUAL')),
  -- Bất biến 9: số (hàng × chi nhánh) chạy lại; NULL = toàn bộ.
  replay_sample integer NULL,
  status text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','OK','PROBLEMS','FAILED')),
  problem_count integer NOT NULL DEFAULT 0,
  problems jsonb NOT NULL DEFAULT '[]',
  error text NULL,
  started_by uuid NULL REFERENCES users(id)
);
CREATE INDEX invariant_runs_started_idx ON invariant_runs (started_at DESC);
