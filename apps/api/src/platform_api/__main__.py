import uvicorn
from platform_shared import get_settings

if __name__ == "__main__":
    settings = get_settings()
    uvicorn.run(
        "platform_api.main:app",
        host=settings.api_host,
        port=settings.api_port,
        reload=settings.app_debug,
    )
