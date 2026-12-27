export function roleExample(fnSet: Set<string>, _shallow: boolean) {
    fnSet.add(roleExample.name);
    return {
        id: 1,

        name: 'staff',
    };
}
