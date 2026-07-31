.PHONY: db-up

db-up:
	docker compose up -d postgres redis
	docker ps
