type c1<T> = {
    a: T,
    b: 2
}

const c: c1<number> = {
    a: 1,
    b: 2
};

interface c3 {
    a: number,
    b: number
}

const d: c3 = {
    a: 1,
    b: c.b
};

d;


// inst: 1, obj: 4