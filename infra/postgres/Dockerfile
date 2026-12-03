# PostgreSQL 16 + công cụ sao lưu (chỉ dùng công cụ có sẵn của PostgreSQL — không cài thêm gói):
#   WAL nén gzip đẩy liên tục ra /sao-luu/wal (archive_command, mỗi ≤ 60 giây)
#   + bản nền hằng đêm (pg_basebackup) + pg_dump → khôi phục về bất kỳ thời điểm nào.
FROM postgres:16
COPY infra/postgres/day-wal.sh /usr/local/bin/day-wal
COPY infra/postgres/lay-wal.sh /usr/local/bin/lay-wal
COPY infra/postgres/lich-sao-luu.sh /usr/local/bin/lich-sao-luu
COPY infra/postgres/khoi-phuc-du-lieu.sh /usr/local/bin/khoi-phuc-du-lieu
COPY infra/postgres/vao-db.sh /usr/local/bin/vao-db
RUN chmod +x /usr/local/bin/day-wal /usr/local/bin/lay-wal /usr/local/bin/lich-sao-luu /usr/local/bin/khoi-phuc-du-lieu /usr/local/bin/vao-db
ENV TZ=Asia/Ho_Chi_Minh
ENTRYPOINT ["vao-db"]
CMD ["postgres"]
