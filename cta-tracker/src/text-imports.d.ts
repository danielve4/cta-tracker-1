// angular.json loads .md files as text (the "loader" option), so importing one gives its contents.
declare module '*.md' {
  const text: string;
  export default text;
}
