// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
declare module 'clipper-lib' {
  type IntPoint = { X: number; Y: number };
  const ClipperLib: {
    Clipper: {
      new (): {
        AddPaths(paths: IntPoint[][], polyType: number, closed: boolean): void;
        Execute(clipType: number, solution: IntPoint[][], subjFill: number, clipFill: number): boolean;
      };
      Orientation(path: IntPoint[]): boolean;
    };
    ClipperOffset: new (miterLimit?: number, arcTolerance?: number) => {
      AddPath(path: IntPoint[], joinType: number, endType: number): void;
      AddPaths(paths: IntPoint[][], joinType: number, endType: number): void;
      Execute(solution: IntPoint[][], delta: number): void;
    };
    JoinType: { jtSquare: number; jtRound: number; jtMiter: number };
    EndType: { etClosedPolygon: number; etClosedLine: number; etOpenButt: number; etOpenSquare: number; etOpenRound: number };
    PolyType: { ptSubject: number; ptClip: number };
    ClipType: { ctIntersection: number; ctUnion: number; ctDifference: number; ctXor: number };
    PolyFillType: { pftEvenOdd: number; pftNonZero: number; pftPositive: number; pftNegative: number };
  };
  export default ClipperLib;
}
