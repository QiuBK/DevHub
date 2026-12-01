#!/bin/bash
# 准备演示环境：启动 Redis 与 MariaDB，写入示例数据
set -e

echo "=== 启动 Redis ==="
redis-server --daemonize yes --port 6379 --save ""
redis-cli set "user:1:name" "Alice"
redis-cli set "user:2:name" "Bob"
redis-cli hset "user:1:profile" name Alice age "30" city "Beijing" role "developer"
redis-cli hset "user:2:profile" name Bob age "28" city "Shanghai" role "tester"
redis-cli rpush "queue:jobs" "job-001" "job-002" "job-003"
redis-cli sadd "tags:devhub" "database" "redis" "developer-tools"
redis-cli zadd "ranking:devhub" 100 "DevHub" 90 "DBeaver" 80 "TablePlus"
redis-cli expire "user:2:name" 3600
echo "Redis 示例数据已写入（7 个 Key）"

echo "=== 启动 MariaDB ==="
mkdir -p /run/mysqld && chown -R mysql:mysql /run/mysqld 2>/dev/null || true
if ! mysqladmin ping >/dev/null 2>&1; then
  mysqld_safe --user=mysql >/tmp/devhub-mysqld.log 2>&1 &
  for i in $(seq 1 30); do
    mysqladmin ping >/dev/null 2>&1 && break
    sleep 1
  done
fi

mysql -uroot <<'SQL'
CREATE DATABASE IF NOT EXISTS devhub_demo CHARACTER SET utf8mb4;
USE devhub_demo;
CREATE TABLE IF NOT EXISTS users (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(64) NOT NULL,
  email VARCHAR(128) NOT NULL,
  age INT,
  city VARCHAR(64),
  active BOOLEAN DEFAULT TRUE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO users (name, email, age, city, active) VALUES
  ('Alice Chen', 'alice@example.com', 30, 'Beijing', TRUE),
  ('Bob Wang', 'bob@example.com', 28, 'Shanghai', TRUE),
  ('Carol Li', 'carol@example.com', 35, 'Shenzhen', FALSE),
  ('David Zhang', 'david@example.com', 26, 'Hangzhou', TRUE),
  ('Eva Liu', 'eva@example.com', 32, 'Chengdu', TRUE);

CREATE TABLE IF NOT EXISTS orders (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT,
  product VARCHAR(128),
  amount DECIMAL(10,2),
  status VARCHAR(32),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO orders (user_id, product, amount, status) VALUES
  (1, 'DevHub Pro License', 99.00, 'paid'),
  (2, 'Database Starter', 29.50, 'paid'),
  (3, 'Team Plan', 199.00, 'pending'),
  (1, 'Cloud Sync Addon', 19.00, 'paid');
SQL
echo "MariaDB 示例数据已写入（devhub_demo 库，users / orders 表）"

echo "=== 演示环境就绪 ==="
echo "Redis:  127.0.0.1:6379  (无密码)"
echo "MySQL:  127.0.0.1:3306  (root / 无密码 / devhub_demo)"
