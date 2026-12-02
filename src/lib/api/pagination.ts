export type Page<T> = {
    items: T[];
    next_after?: string | null;
};
