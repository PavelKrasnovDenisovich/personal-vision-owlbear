Мастерская карт 0.2.0 для GitHub Desktop

Распакуй весь архив в «Загрузки», отдельно от проекта. Открой GitHub Desktop и выбери personal-vision-owlbear, ветку main. Запусти INSTALL.cmd двойным щелчком.

Скрипт ищет указанную папку
C:\Users\LaB0R\OneDrive\Документы\ChatGPT\Днд расширения\personal-vision-owlbear

Если в OneDrive папка «Документы» физически называется Documents, проверяется и этот путь. Если программа не нашла репозиторий, в GitHub Desktop нажми Ctrl + Shift + F. Перетащи саму папку personal-vision-owlbear на INSTALL.cmd или скопируй папку map-studio из архива в owlbear-extension\public внутри проекта.

Установщик проверяет адрес origin и ветку main. Он добавляет только отсутствующие файлы в owlbear-extension\public\map-studio. При обнаружении отличающегося файла программа остановится. Рядом с INSTALL.cmd записывается отчёт result.txt. Дополнительная копия репозитория не создаётся.

Когда в окне появится 8 файлов, выбери один вариант.

• Введи COMMIT и нажми Enter. Если локальный коммит создан, его номер появится в окне. В GitHub Desktop открой History и проверь «Мастерская карт 0.2.0». Вкладка Changes после коммита может быть пустой.
• Нажми Enter без ввода. В GitHub Desktop открой Changes. Для коммита выдели только восемь файлов map-studio, введи название «Мастерская карт 0.2.0» и нажми Commit to main.

Если GitHub Desktop не переключился на эту папку, открой File → Add Local Repository и вставь путь из строки «Папка» в result.txt. Перед отправкой проверь, какие ещё локальные коммиты ожидают публикации. Push origin отправляет все исходящие коммиты текущей ветки. Сам установщик ничего не отправляет.

После Push origin дождись успешной сборки нового коммита
https://github.com/PavelKrasnovDenisovich/personal-vision-owlbear/actions

Для Add Extension в Owlbear используй адрес
https://pavelkrasnovdenisovich.github.io/personal-vision-owlbear/map-studio/manifest.json

Включи «Мастерскую карт» в комнате. Эскизы работают сразу. Для генерации нейросетью нужен запущенный локальный сервер Map Studio 0.2.0 и ComfyUI с моделью. В этой сборке только файлы для GitHub Pages и установщик. Исходный текст команд для просмотра находится в setup.txt.
