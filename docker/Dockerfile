FROM php:8.5-cli

# git, unzip            : Composerのライブラリ取得用
# ffmpeg                : 音声変換用
# python3, python3-venv : 音声解析用
# pdo_mysql             : MySQL接続用
# pcntl                 : キューの処理時間制限用
RUN apt-get update \
 && apt-get install -y --no-install-recommends git unzip ffmpeg python3 python3-venv \
 && docker-php-ext-install pdo_mysql pcntl

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
# PHPが自動で読み込む場所に置く
COPY docker/php.ini /usr/local/etc/php/conf.d/app.ini

# OSのPythonと分けるため、専用の環境(venv)に入れる
COPY analysis/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install -r /tmp/requirements.txt
ENV PATH="/opt/venv/bin:$PATH"

# Ubuntu側のユーザー番号と合わせ、作成したファイルの権限エラーを防ぐ
RUN useradd -m -u 1000 dev
USER dev
WORKDIR /var/www/html
