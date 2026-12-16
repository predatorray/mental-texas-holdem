// The protocol-layer tests were written for Jest; vitest's `vi` is aliased as `jest`.
declare const jest: typeof import('vitest').vi;
declare namespace jest {
  type Mock<T extends (...args: any[]) => any = (...args: any[]) => any> = import('vitest').Mock<T>;
}
