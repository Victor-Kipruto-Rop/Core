class AuthenticationError(Exception):
    def __init__(self, message: str = "Authentication failed") -> None:
        super().__init__(message)
