import { describe, expect, it } from "vitest";
import { formatDuration, parseFit, parseGpx, parsePaceToSeconds, parseTcx } from "./watchImport";

describe("importação do treino do relógio", () => {
  it("lê GPX do Zepp/Garmin com distância, tempo e FC média", () => {
    // 10 pontos no equador, 0,01° de longitude entre eles (~1.112 m cada trecho)
    const points = Array.from({ length: 10 }, (_, index) => {
      const lon = (index * 0.01).toFixed(4);
      const minute = String(index * 6).padStart(2, "0");
      return `<trkpt lat="0" lon="${lon}"><time>2026-12-15T06:${minute}:00Z</time>` +
        `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + index}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`;
    }).join("");
    const workout = parseGpx(
      `<?xml version="1.0"?><gpx version="1.1" creator="Zepp"><trk><trkseg>${points}</trkseg></trk></gpx>`,
    );
    expect(workout.source).toBe("gpx");
    expect(workout.distanceKm).toBeGreaterThan(9.9);
    expect(workout.distanceKm).toBeLessThan(10.1);
    expect(workout.durationSeconds).toBe(54 * 60);
    expect(workout.avgHeartRate).toBe(145); // média de 140..149 = 144,5 → 145
    expect(workout.paceSecondsPerKm).toBeGreaterThan(315);
    expect(workout.paceSecondsPerKm).toBeLessThan(333);
  });

  it("lê TCX do Garmin Connect com voltas, distância e FC", () => {
    const trackpoints = [150, 152, 154].map((hr, index) =>
      `<Trackpoint><Time>2026-12-15T06:0${index}:00Z</Time><DistanceMeters>${index * 500}</DistanceMeters>` +
      `<HeartRateBpm><Value>${hr}</Value></HeartRateBpm></Trackpoint>`,
    ).join("");
    const workout = parseTcx(
      `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="Running">` +
        `<Lap><TotalTimeSeconds>1500</TotalTimeSeconds><DistanceMeters>5000</DistanceMeters>` +
        `<AverageHeartRateBpm><Value>152</Value></AverageHeartRateBpm><Track>${trackpoints}</Track></Lap>` +
        `</Activity></Activities></TrainingCenterDatabase>`,
    );
    expect(workout.source).toBe("tcx");
    expect(workout.distanceKm).toBe(5);
    expect(workout.durationSeconds).toBe(1500);
    expect(workout.avgHeartRate).toBe(152);
    expect(workout.paceSecondsPerKm).toBe(300);
  });

  it("lê FIT binário (session) do Garmin/Zepp", () => {
    const bytes: number[] = [];
    // Cabeçalho FIT de 12 bytes: tamanho, protocolo, perfil, tamanho dos dados, ".FIT"
    const header = [12, 0x20, 0x54, 0x08, 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54];
    const body: number[] = [];
    const u16 = (value: number) => [value & 0xff, (value >> 8) & 0xff];
    const u32 = (value: number) => [
      value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff,
    ];
    // Definição local 0 = session (global 18), little-endian
    body.push(0x40, 0, 0, ...u16(18), 4);
    body.push(2, 4, 6); // total_elapsed_time uint32
    body.push(8, 4, 6); // total_timer_time uint32
    body.push(9, 4, 6); // total_distance uint32
    body.push(16, 1, 2); // avg_heart_rate uint8
    // Dados da session: 8,2 km em 2.460 s, FC média 148
    body.push(0x00, ...u32(2_460_000), ...u32(2_460_000), ...u32(820_000), 148);
    const dataSize = body.length;
    header[4] = dataSize & 0xff;
    header[5] = (dataSize >> 8) & 0xff;
    bytes.push(...header, ...body, 0, 0); // CRC final ignorado pelo leitor

    const workout = parseFit(new Uint8Array(bytes));
    expect(workout.source).toBe("fit");
    expect(workout.distanceKm).toBeCloseTo(8.2, 5);
    expect(workout.durationSeconds).toBe(2460);
    expect(workout.avgHeartRate).toBe(148);
    expect(workout.paceSecondsPerKm).toBe(300);
  });

  it("rejeita arquivo sem distância/tempo com mensagem clara", () => {
    expect(() => parseGpx("<gpx><trk></trk></gpx>")).toThrow(/distância/);
    expect(() => parseFit(new Uint8Array([1, 2, 3]))).toThrow(/FIT/);
  });

  it("formata duração e entende pace digitado", () => {
    expect(formatDuration(2460)).toBe("41:00");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(parsePaceToSeconds("5'12/km")).toBe(312);
    expect(parsePaceToSeconds("5:12")).toBe(312);
    expect(parsePaceToSeconds("")).toBeNull();
  });
});
