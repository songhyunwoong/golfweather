# 골프날씨 API (v1)

다른 서비스의 서버가 골프장 날씨를 가져갈 수 있는 읽기 전용 JSON입니다. 인증과 호출 제한이 없고, 주소만 호출하면 됩니다.

기본 주소: `https://songhyunwoong.github.io/golfweather/api/v1`

- 예보는 3시간마다 새로 만들어집니다(KST 02:25, 05:25, … 기준으로 15~30분 뒤 반영). 2시간 간격 호출이면 충분합니다.
- 응답의 `generated`가 이전과 같으면 내용이 바뀌지 않은 것입니다.
- 모든 날짜와 시각은 한국 시간(KST)입니다.
- 브라우저에서 직접 호출해도 됩니다(CORS 허용).

## 1. 골프장 목록

`GET /courses.json`

골프장 ID를 찾을 때 한 번 받아 두면 됩니다. ID는 바뀌지 않습니다.

```json
{
  "generated": "2026-12-03T14:26+09:00",
  "courses": [
    { "id": "osm-w378414559", "name": "한성CC", "aliases": ["한성"], "sido": "경기도", "sigungu": "용인시기흥구", "lat": 37.3103, "lon": 127.1177 }
  ]
}
```

## 2. 골프장별 날짜 요약 (달력용)

`GET /daily/{id}.json`

예: `/daily/osm-w378414559.json`

오늘부터 15일 뒤까지 하루에 한 줄씩 나옵니다. 값은 앱의 "블렌드"(5개 모델 종합) 예보입니다.

```json
{
  "id": "osm-w378414559",
  "name": "한성CC",
  "sido": "경기도",
  "sigungu": "용인시기흥구",
  "lat": 37.3103,
  "lon": 127.1177,
  "generated": "2026-12-03T14:26+09:00",
  "timezone": "Asia/Seoul",
  "model": "blend",
  "units": { "temp": "°C", "precip": "mm", "wind": "m/s" },
  "days": [
    {
      "date": "2026-12-05",
      "days_ahead": 2,
      "weather": "비",
      "icon": "🌧️",
      "temp_max": 9.8,
      "temp_min": 6.2,
      "precip_mm": 30.8,
      "precip_mm_daytime": 11.5,
      "wind_max_ms": 1.2,
      "gust_max_ms": 4.2,
      "rain_models": 5,
      "rain_models_total": 5,
      "reference_only": false
    }
  ]
}
```

| 필드 | 뜻 |
|---|---|
| `date` | 날짜 (KST) |
| `days_ahead` | 오늘이 0, 내일이 1 |
| `weather` | 낮(06~18시) 날씨: `맑음`, `구름 조금`, `흐림`, `비`, `눈`. 낮 강수량이 1 mm 이상이면 비 또는 눈 |
| `icon` | 날씨 이모지 |
| `temp_max`, `temp_min` | 하루 최고·최저 기온 (°C, 골프장 고도 보정) |
| `precip_mm` | 하루(00~24시) 강수량 합계 |
| `precip_mm_daytime` | 낮(06~18시) 강수량 합계 |
| `wind_max_ms`, `gust_max_ms` | 낮 시간의 최대 풍속과 최대 돌풍 (m/s). 값이 없으면 `null` |
| `rain_models` / `rain_models_total` | 낮 시간에 비를 예보한 모델 수 / 전체 모델 수 |
| `reference_only` | `true`면 8일 뒤 이후라 참고용 (비 오는 날은 거의 맞지 않음) |

마지막 날짜는 예보가 끝나는 날이라 일부 값이 비어 있을 수 있습니다.

### 티업 시간대별 값 (`rounds`)

각 날짜 안에 `rounds` 배열이 있습니다. 티업 05:00부터 15:00까지 1시간 간격으로 11개이고, 각각 티업 시각부터 5시간 동안의 요약입니다(앱의 "라운드" 카드와 같은 계산).

```json
{
  "date": "2026-12-05",
  "rounds": [
    {
      "tee": "07:00",
      "end": "12:00",
      "weather": "비",
      "temp_min": 7.4,
      "temp_max": 7.6,
      "feels_min": 5.1,
      "precip_mm": 3.0,
      "precip_max_mm_h": 0.6,
      "wind_avg_ms": 1.2,
      "wind_max_ms": 1.3,
      "gust_max_ms": 7.6,
      "wind_from_deg": 39,
      "rain_models": 3,
      "rain_models_total": 5
    }
  ]
}
```

| 필드 | 뜻 |
|---|---|
| `tee`, `end` | 티업 시각과 라운드가 끝나는 시각 (KST) |
| `weather` | `비`, `눈`, `비 없음`. 5시간 강수량이 0.5 mm 이상이면 비(기온이 0.5°C 이하면 눈) |
| `temp_min`, `temp_max` | 라운드 중 최저·최고 기온 |
| `feels_min` | 라운드 중 가장 낮은 체감온도 |
| `precip_mm` | 5시간 강수량 합계 |
| `precip_max_mm_h` | 가장 많이 오는 1시간의 강수량 |
| `wind_avg_ms`, `wind_max_ms`, `gust_max_ms` | 평균 풍속, 최대 풍속, 최대 돌풍 |
| `wind_from_deg` | 바람이 불어오는 방향 (0 북, 90 동, 180 남, 270 서) |
| `rain_models` / `rain_models_total` | 라운드 시간에 0.5 mm 이상 비를 예보한 모델 수 / 전체 모델 수 |

예보가 끝나는 마지막 날짜는 `rounds`가 빈 배열일 수 있습니다. 파일 하나는 약 45 KB입니다.

## 3. 시간별 값이 필요할 때

`GET https://songhyunwoong.github.io/golfweather/data/fc/{id}.json`

앱이 쓰는 원본입니다. `time`(1시간 간격, 384개)과 `models.{blend|icon|ifs|aifs|ukmo|gfs|kma}.{t|ap|p|w|wd|g|c|wc}` 배열이 같은 순서로 들어 있습니다(기온, 체감, 강수 mm, 풍속, 풍향, 돌풍, 구름 %, 날씨 코드).

## 호출 예

```bash
curl -s https://songhyunwoong.github.io/golfweather/api/v1/daily/osm-w378414559.json
```

```js
const r = await fetch("https://songhyunwoong.github.io/golfweather/api/v1/daily/osm-w378414559.json");
const { days } = await r.json();
const byDate = Object.fromEntries(days.map(d => [d.date, d]));   // 달력 날짜에 맞춰 꺼내 쓰기
const round = byDate["2026-12-05"].rounds.find(r => r.tee === "07:00");   // 그날 7시 티업
```

## 알아둘 점

- 정적 파일이라 응답이 최대 10분쯤 캐시됩니다.
- 없는 ID는 404가 납니다.
- 개인용으로 만든 개발 중 서비스라, 주소나 필드는 예고 후 바뀔 수 있습니다. 바뀌면 `v2`로 새로 냅니다.
- 출처 표기: Open-Meteo 오픈데이터(CC BY 4.0), 기상청, © OpenStreetMap contributors.
